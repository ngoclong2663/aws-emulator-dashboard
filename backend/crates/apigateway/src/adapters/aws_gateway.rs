use std::collections::{BTreeMap, HashMap};

use async_trait::async_trait;
use aws_sdk_apigateway::types::{
    ApiStage, Op, PatchOperation, QuotaPeriodType, QuotaSettings, ThrottleSettings,
};
use aws_sdk_apigatewayv2::types::{
    AccessLogSettings, AuthorizationType, AuthorizerType, Cors as SdkCors, IntegrationType,
    JwtConfiguration, ProtocolType, RouteSettings,
};
use aws_smithy_types::DateTime;
use shared::aws::{AwsClients, Clients, aws_failure, iso_from_millis};

use crate::{
    domain::{
        AuthorizerFields, AuthorizerRecord, Cors, CorsInput, Deployment, HttpApiRecord,
        IntegrationFields, IntegrationRecord, KeyRecord, MethodIntegrationRecord, MethodRecord,
        NamedRef, Patch, PlanRecord, ResourceRecord, RestApiRecord, RestAuthorizerRecord,
        RestDeploymentRecord, RestStageRecord, RouteFields, RouteRecord, StageFields, StageRecord,
        Tags, Throttle,
    },
    ports::out::{GatewayStore, R},
};

/// How many pages a list reads at most (`tokenPages`).
const PAGES_MAX: usize = 50;

/// [`GatewayStore`] backed by the AWS SDKs pointed at the emulator.
pub struct AwsGatewayStore {
    aws: AwsClients,
}

impl AwsGatewayStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn clients(&self) -> R<Clients> {
        Ok(self.aws.get().await?)
    }
}

/// The JavaScript SDK reads the microseconds of API Gateway's dates (rest-json) and drops them:
/// .386603 is .386 (measured), not rounded.
fn iso(d: Option<&DateTime>) -> Option<String> {
    d.map(|d| {
        iso_from_millis(i64::try_from(d.as_nanos().div_euclid(1_000_000)).unwrap_or(i64::MAX))
    })
}

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

fn tags_of(t: Option<&HashMap<String, String>>) -> Tags {
    t.map(|t| t.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default()
}

fn next(token: Option<&str>) -> Option<String> {
    token.filter(|t| !t.is_empty()).map(str::to_owned)
}

fn int(v: Option<i32>) -> Option<i64> {
    v.map(i64::from)
}

fn int32(v: i64) -> i32 {
    v.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

fn cors_of(c: &aws_sdk_apigatewayv2::types::Cors) -> Cors {
    Cors {
        allow_origins: c.allow_origins().to_vec(),
        allow_methods: c.allow_methods().to_vec(),
        allow_headers: c.allow_headers().to_vec(),
        expose_headers: c.expose_headers().to_vec(),
        max_age: int(c.max_age()),
        allow_credentials: c.allow_credentials().unwrap_or(false),
    }
}

fn sdk_cors(c: &CorsInput) -> SdkCors {
    SdkCors::builder()
        .set_allow_origins(Some(c.allow_origins.clone()))
        .set_allow_methods(Some(c.allow_methods.clone()))
        .set_allow_headers(Some(c.allow_headers.clone()))
        .set_expose_headers(Some(c.expose_headers.clone()))
        .set_max_age(c.max_age.map(int32))
        .allow_credentials(c.allow_credentials)
        .build()
}

/// An HTTP API from GetApis' items or GetApi's output: the same fields, two types.
macro_rules! http_api_of {
    ($a:expr) => {
        HttpApiRecord {
            id: owned($a.api_id()),
            name: owned($a.name()),
            protocol: $a.protocol_type().map(|p| p.as_str().to_owned()),
            description: owned($a.description()),
            endpoint: owned($a.api_endpoint()),
            created: iso($a.created_date()),
            tags: tags_of($a.tags()),
            cors: $a.cors_configuration().map(cors_of),
        }
    };
}

fn stage_of(s: &aws_sdk_apigatewayv2::types::Stage) -> StageRecord {
    let d = s.default_route_settings();
    let mut route_settings: Vec<(String, Option<f64>, Option<i64>)> = s
        .route_settings()
        .map(|m| {
            m.iter()
                .map(|(k, v)| {
                    (
                        k.clone(),
                        v.throttling_rate_limit(),
                        int(v.throttling_burst_limit()),
                    )
                })
                .collect()
        })
        .unwrap_or_default();
    route_settings.sort_by(|a, b| a.0.cmp(&b.0));
    StageRecord {
        name: owned(s.stage_name()),
        auto_deploy: s.auto_deploy(),
        deployment_id: owned(s.deployment_id()),
        default_rate: d.and_then(|d| d.throttling_rate_limit()),
        default_burst: d.and_then(|d| int(d.throttling_burst_limit())),
        route_settings,
        access_log: s
            .access_log_settings()
            .map(|a| (owned(a.destination_arn()), owned(a.format()))),
        variables: tags_of(s.stage_variables()),
        updated: iso(s.last_updated_date()),
    }
}

fn throttle_settings(t: &Throttle) -> RouteSettings {
    RouteSettings::builder()
        .throttling_rate_limit(t.rate)
        .throttling_burst_limit(int32(t.burst))
        .build()
}

fn route_map(m: &BTreeMap<String, Throttle>) -> HashMap<String, RouteSettings> {
    m.iter()
        .map(|(k, t)| (k.clone(), throttle_settings(t)))
        .collect()
}

fn access_log(a: &Option<(String, String)>) -> Option<AccessLogSettings> {
    a.as_ref().map(|(arn, format)| {
        AccessLogSettings::builder()
            .destination_arn(arn)
            .format(format)
            .build()
    })
}

fn variables(v: &Tags) -> HashMap<String, String> {
    v.iter().map(|(k, v)| (k.clone(), v.clone())).collect()
}

fn patches(ops: &[Patch]) -> Vec<PatchOperation> {
    ops.iter()
        .map(|p| {
            PatchOperation::builder()
                .op(Op::from(p.op))
                .path(&p.path)
                .set_value(p.value.clone())
                .build()
        })
        .collect()
}

/// A REST API from GetRestApis' items or GetRestApi's output: the same fields, two types.
macro_rules! rest_api_of {
    ($a:expr) => {
        RestApiRecord {
            id: owned($a.id()),
            name: owned($a.name()),
            description: owned($a.description()),
            created: iso($a.created_date()),
            tags: tags_of($a.tags()),
            endpoint_type: $a
                .endpoint_configuration()
                .and_then(|e| e.types().first())
                .map(|t| t.as_str().to_owned()),
            api_key_source: $a.api_key_source().map(|k| k.as_str().to_owned()),
            policy: owned($a.policy()),
        }
    };
}

fn rest_stage_of(s: &aws_sdk_apigateway::types::Stage) -> RestStageRecord {
    let mut method_settings: Vec<(String, f64, i64)> = s
        .method_settings()
        .map(|m| {
            m.iter()
                .map(|(k, v)| {
                    (
                        k.clone(),
                        v.throttling_rate_limit(),
                        i64::from(v.throttling_burst_limit()),
                    )
                })
                .collect()
        })
        .unwrap_or_default();
    method_settings.sort_by(|a, b| a.0.cmp(&b.0));
    RestStageRecord {
        name: owned(s.stage_name()),
        deployment_id: owned(s.deployment_id()),
        variables: tags_of(s.variables()),
        method_settings,
        created: iso(s.created_date()),
        updated: iso(s.last_updated_date()),
    }
}

fn plan_of(
    id: Option<&str>,
    name: Option<&str>,
    description: Option<&str>,
    stages: &[ApiStage],
    throttle: Option<&ThrottleSettings>,
    quota: Option<&QuotaSettings>,
) -> PlanRecord {
    PlanRecord {
        id: owned(id),
        name: owned(name),
        description: owned(description),
        api_stages: stages
            .iter()
            .map(|s| (owned(s.api_id()), owned(s.stage())))
            .collect(),
        throttle: throttle.map(|t| (t.rate_limit(), i64::from(t.burst_limit()))),
        quota: quota.map(|q| {
            (
                i64::from(q.limit()),
                q.period().map(|p| p.as_str().to_owned()),
                i64::from(q.offset()),
            )
        }),
    }
}

fn key_of(
    id: Option<&str>,
    name: Option<&str>,
    enabled: bool,
    description: Option<&str>,
    created: Option<&DateTime>,
    value: Option<&str>,
) -> KeyRecord {
    KeyRecord {
        id: owned(id),
        name: owned(name),
        enabled: Some(enabled),
        description: owned(description),
        created: iso(created),
        value: owned(value),
    }
}

#[async_trait]
impl GatewayStore for AwsGatewayStore {
    async fn http_apis(&self) -> R<Vec<HttpApiRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .apigateway
                .get_apis()
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|a| http_api_of!(a)));
            token = next(page.next_token());
            if token.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn http_api(&self, id: &str) -> R<HttpApiRecord> {
        let c = self.clients().await?;
        let a = c
            .apigateway
            .get_api()
            .api_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(http_api_of!(a))
    }

    async fn routes(&self, api: &str) -> R<Vec<RouteRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .apigateway
                .get_routes()
                .api_id(api)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|r| RouteRecord {
                id: owned(r.route_id()),
                key: owned(r.route_key()),
                target: owned(r.target()),
                authorization_type: r.authorization_type().map(|a| a.as_str().to_owned()),
                authorizer_id: owned(r.authorizer_id()),
                scopes: r.authorization_scopes().to_vec(),
            }));
            token = next(page.next_token());
            if token.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn integrations(&self, api: &str) -> R<Vec<IntegrationRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .apigateway
                .get_integrations()
                .api_id(api)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|i| IntegrationRecord {
                id: owned(i.integration_id()),
                kind: i.integration_type().map(|t| t.as_str().to_owned()),
                uri: owned(i.integration_uri()),
                method: owned(i.integration_method()),
                payload_version: owned(i.payload_format_version()),
                timeout_ms: int(i.timeout_in_millis()),
            }));
            token = next(page.next_token());
            if token.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn authorizers(&self, api: &str) -> R<Vec<AuthorizerRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .apigateway
                .get_authorizers()
                .api_id(api)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|a| {
                AuthorizerRecord {
                    id: owned(a.authorizer_id()),
                    name: owned(a.name()),
                    kind: a.authorizer_type().map(|t| t.as_str().to_owned()),
                    identity_source: a.identity_source().to_vec(),
                    issuer: owned(a.jwt_configuration().and_then(|j| j.issuer())),
                    audience: a
                        .jwt_configuration()
                        .map(|j| j.audience().to_vec())
                        .unwrap_or_default(),
                    uri: owned(a.authorizer_uri()),
                    simple_responses: a.enable_simple_responses(),
                    payload_version: owned(a.authorizer_payload_format_version()),
                    ttl: int(a.authorizer_result_ttl_in_seconds()),
                }
            }));
            token = next(page.next_token());
            if token.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn stages(&self, api: &str) -> R<Vec<StageRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .apigateway
                .get_stages()
                .api_id(api)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(stage_of));
            token = next(page.next_token());
            if token.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn stage(&self, api: &str, name: &str) -> R<StageRecord> {
        let c = self.clients().await?;
        let s = c
            .apigateway
            .get_stage()
            .api_id(api)
            .stage_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        let d = s.default_route_settings();
        Ok(StageRecord {
            name: owned(s.stage_name()),
            auto_deploy: s.auto_deploy(),
            deployment_id: owned(s.deployment_id()),
            default_rate: d.and_then(|d| d.throttling_rate_limit()),
            default_burst: d.and_then(|d| int(d.throttling_burst_limit())),
            route_settings: s
                .route_settings()
                .map(|m| {
                    let mut all: Vec<(String, Option<f64>, Option<i64>)> = m
                        .iter()
                        .map(|(k, v)| {
                            (
                                k.clone(),
                                v.throttling_rate_limit(),
                                int(v.throttling_burst_limit()),
                            )
                        })
                        .collect();
                    all.sort_by(|a, b| a.0.cmp(&b.0));
                    all
                })
                .unwrap_or_default(),
            access_log: s
                .access_log_settings()
                .map(|a| (owned(a.destination_arn()), owned(a.format()))),
            variables: tags_of(s.stage_variables()),
            updated: iso(s.last_updated_date()),
        })
    }

    async fn deployments(&self, api: &str) -> R<Vec<Deployment>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut token = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .apigateway
                .get_deployments()
                .api_id(api)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|d| {
                Deployment {
                    id: d.deployment_id().unwrap_or_default().to_owned(),
                    status: d
                        .deployment_status()
                        .map(|s| s.as_str().to_owned())
                        .filter(|s| !s.is_empty()),
                    auto_deployed: d.auto_deployed().unwrap_or(false),
                    created: iso(d.created_date()),
                    description: owned(d.description()).filter(|s| !s.is_empty()),
                }
            }));
            token = next(page.next_token());
            if token.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn create_http_api(
        &self,
        name: &str,
        description: Option<&str>,
        cors: Option<&CorsInput>,
    ) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .apigateway
            .create_api()
            .name(name)
            .protocol_type(ProtocolType::Http)
            .set_description(description.map(str::to_owned))
            .set_cors_configuration(cors.map(sdk_cors))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.api_id().unwrap_or_default().to_owned())
    }

    async fn update_http_api(
        &self,
        id: &str,
        name: &str,
        description: &str,
        cors: Option<&CorsInput>,
    ) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .update_api()
            .api_id(id)
            .name(name)
            .description(description)
            .set_cors_configuration(cors.map(sdk_cors))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_cors(&self, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_cors_configuration()
            .api_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_http_api(&self, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_api()
            .api_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_route(&self, api: &str, f: &RouteFields) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .apigateway
            .create_route()
            .api_id(api)
            .route_key(&f.route_key)
            .set_target(f.target.clone())
            .authorization_type(AuthorizationType::from(f.authorization_type.as_str()))
            .set_authorizer_id(f.authorizer_id.clone())
            .set_authorization_scopes(f.scopes.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.route_id().unwrap_or_default().to_owned())
    }

    async fn update_route(&self, api: &str, id: &str, f: &RouteFields) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .update_route()
            .api_id(api)
            .route_id(id)
            .route_key(&f.route_key)
            .set_target(f.target.clone())
            .authorization_type(AuthorizationType::from(f.authorization_type.as_str()))
            .set_authorizer_id(f.authorizer_id.clone())
            .set_authorization_scopes(f.scopes.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_route(&self, api: &str, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_route()
            .api_id(api)
            .route_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_integration(&self, api: &str, f: &IntegrationFields) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .apigateway
            .create_integration()
            .api_id(api)
            .integration_type(IntegrationType::from(f.kind.as_str()))
            .integration_uri(&f.uri)
            .set_integration_method(f.method.clone())
            .payload_format_version(&f.payload_version)
            .timeout_in_millis(int32(f.timeout_ms))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.integration_id().unwrap_or_default().to_owned())
    }

    async fn update_integration(&self, api: &str, id: &str, f: &IntegrationFields) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .update_integration()
            .api_id(api)
            .integration_id(id)
            .integration_type(IntegrationType::from(f.kind.as_str()))
            .integration_uri(&f.uri)
            .set_integration_method(f.method.clone())
            .payload_format_version(&f.payload_version)
            .timeout_in_millis(int32(f.timeout_ms))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_integration(&self, api: &str, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_integration()
            .api_id(api)
            .integration_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_authorizer(&self, api: &str, f: &AuthorizerFields) -> R<String> {
        let c = self.clients().await?;
        let call = c.apigateway.create_authorizer().api_id(api);
        let call = match f {
            AuthorizerFields::Jwt {
                name,
                identity_source,
                issuer,
                audience,
            } => call
                .authorizer_type(AuthorizerType::Jwt)
                .name(name)
                .set_identity_source(Some(identity_source.clone()))
                .jwt_configuration(
                    JwtConfiguration::builder()
                        .issuer(issuer)
                        .set_audience(Some(audience.clone()))
                        .build(),
                ),
            AuthorizerFields::Request {
                name,
                identity_source,
                uri,
                simple_responses,
                ttl,
            } => call
                .authorizer_type(AuthorizerType::Request)
                .name(name)
                .set_identity_source(Some(identity_source.clone()))
                .authorizer_uri(uri)
                .authorizer_payload_format_version("2.0")
                .enable_simple_responses(*simple_responses)
                .authorizer_result_ttl_in_seconds(int32(*ttl)),
        };
        let out = call.send().await.map_err(aws_failure)?;
        Ok(out.authorizer_id().unwrap_or_default().to_owned())
    }

    async fn update_authorizer(&self, api: &str, id: &str, f: &AuthorizerFields) -> R<()> {
        let c = self.clients().await?;
        let call = c
            .apigateway
            .update_authorizer()
            .api_id(api)
            .authorizer_id(id);
        let call = match f {
            AuthorizerFields::Jwt {
                name,
                identity_source,
                issuer,
                audience,
            } => call
                .authorizer_type(AuthorizerType::Jwt)
                .name(name)
                .set_identity_source(Some(identity_source.clone()))
                .jwt_configuration(
                    JwtConfiguration::builder()
                        .issuer(issuer)
                        .set_audience(Some(audience.clone()))
                        .build(),
                ),
            AuthorizerFields::Request {
                name,
                identity_source,
                uri,
                simple_responses,
                ttl,
            } => call
                .authorizer_type(AuthorizerType::Request)
                .name(name)
                .set_identity_source(Some(identity_source.clone()))
                .authorizer_uri(uri)
                .authorizer_payload_format_version("2.0")
                .enable_simple_responses(*simple_responses)
                .authorizer_result_ttl_in_seconds(int32(*ttl)),
        };
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_authorizer(&self, api: &str, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_authorizer()
            .api_id(api)
            .authorizer_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_stage(&self, api: &str, f: &StageFields) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .create_stage()
            .api_id(api)
            .stage_name(&f.name)
            .auto_deploy(f.auto_deploy)
            .set_default_route_settings(f.default_throttle.as_ref().map(throttle_settings))
            .set_route_settings(f.route_settings.as_ref().map(route_map))
            .set_access_log_settings(access_log(&f.access_log))
            .set_stage_variables(f.variables.as_ref().map(variables))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn update_stage(&self, api: &str, f: &StageFields) -> R<()> {
        let c = self.clients().await?;
        // Settings without throttle values clear the stage's throttle: the account's limits apply.
        let defaults = f.default_throttle.as_ref().map_or_else(
            || {
                RouteSettings::builder()
                    .detailed_metrics_enabled(false)
                    .build()
            },
            throttle_settings,
        );
        c.apigateway
            .update_stage()
            .api_id(api)
            .stage_name(&f.name)
            .auto_deploy(f.auto_deploy)
            .default_route_settings(defaults)
            .set_route_settings(f.route_settings.as_ref().map(route_map))
            .set_access_log_settings(access_log(&f.access_log))
            .set_stage_variables(f.variables.as_ref().map(variables))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_route_settings(&self, api: &str, stage: &str, route_key: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_route_settings()
            .api_id(api)
            .stage_name(stage)
            .route_key(route_key)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_access_log_settings(&self, api: &str, stage: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_access_log_settings()
            .api_id(api)
            .stage_name(stage)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_stage(&self, api: &str, name: &str) -> R<()> {
        let c = self.clients().await?;
        c.apigateway
            .delete_stage()
            .api_id(api)
            .stage_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn deploy_http(&self, api: &str, stage: &str, description: Option<&str>) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .apigateway
            .create_deployment()
            .api_id(api)
            .stage_name(stage)
            .set_description(description.map(str::to_owned))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.deployment_id().unwrap_or_default().to_owned())
    }

    async fn rest_apis(&self) -> R<Vec<RestApiRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut position = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .restapi
                .get_rest_apis()
                .set_position(position)
                .limit(500)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|a| rest_api_of!(a)));
            position = next(page.position());
            if position.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn rest_api(&self, id: &str) -> R<RestApiRecord> {
        let c = self.clients().await?;
        let a = c
            .restapi
            .get_rest_api()
            .rest_api_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(rest_api_of!(a))
    }

    async fn resources(&self, api: &str) -> R<Vec<ResourceRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut position = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .restapi
                .get_resources()
                .rest_api_id(api)
                .set_position(position)
                .limit(500)
                .embed("methods")
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|r| {
                let mut methods: Vec<MethodRecord> = r
                    .resource_methods()
                    .map(|m| {
                        m.iter()
                            .map(|(name, m)| MethodRecord {
                                method: name.clone(),
                                authorization_type: owned(m.authorization_type()),
                                authorizer_id: owned(m.authorizer_id()),
                                api_key_required: m.api_key_required(),
                                integration: m.method_integration().map(|i| {
                                    MethodIntegrationRecord {
                                        kind: i.r#type().map(|t| t.as_str().to_owned()),
                                        uri: owned(i.uri()),
                                        http_method: owned(i.http_method()),
                                    }
                                }),
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                methods.sort_by(|a, b| a.method.cmp(&b.method));
                ResourceRecord {
                    id: owned(r.id()),
                    path: owned(r.path()),
                    parent_id: owned(r.parent_id()),
                    methods,
                }
            }));
            position = next(page.position());
            if position.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn rest_authorizers(&self, api: &str) -> R<Vec<RestAuthorizerRecord>> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .get_authorizers()
            .rest_api_id(api)
            .limit(500)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .items()
            .iter()
            .map(|a| RestAuthorizerRecord {
                id: owned(a.id()),
                name: owned(a.name()),
                kind: a.r#type().map(|t| t.as_str().to_owned()),
                identity_source: owned(a.identity_source()),
                uri: owned(a.authorizer_uri()),
                provider_arns: a.provider_arns().to_vec(),
                ttl: int(a.authorizer_result_ttl_in_seconds()),
            })
            .collect())
    }

    async fn rest_stages(&self, api: &str) -> R<Vec<RestStageRecord>> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .get_stages()
            .rest_api_id(api)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.item().iter().map(rest_stage_of).collect())
    }

    async fn rest_stage(&self, api: &str, name: &str) -> R<RestStageRecord> {
        let c = self.clients().await?;
        let s = c
            .restapi
            .get_stage()
            .rest_api_id(api)
            .stage_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        let mut method_settings: Vec<(String, f64, i64)> = s
            .method_settings()
            .map(|m| {
                m.iter()
                    .map(|(k, v)| {
                        (
                            k.clone(),
                            v.throttling_rate_limit(),
                            i64::from(v.throttling_burst_limit()),
                        )
                    })
                    .collect()
            })
            .unwrap_or_default();
        method_settings.sort_by(|a, b| a.0.cmp(&b.0));
        Ok(RestStageRecord {
            name: owned(s.stage_name()),
            deployment_id: owned(s.deployment_id()),
            variables: tags_of(s.variables()),
            method_settings,
            created: iso(s.created_date()),
            updated: iso(s.last_updated_date()),
        })
    }

    async fn rest_deployments(&self, api: &str) -> R<Vec<RestDeploymentRecord>> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .get_deployments()
            .rest_api_id(api)
            .limit(500)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .items()
            .iter()
            .map(|d| RestDeploymentRecord {
                id: owned(d.id()),
                created: iso(d.created_date()),
                description: owned(d.description()),
            })
            .collect())
    }

    async fn deployed_methods(&self, api: &str, deployment: &str) -> R<Vec<(String, bool)>> {
        let c = self.clients().await?;
        let d = c
            .restapi
            .get_deployment()
            .rest_api_id(api)
            .deployment_id(deployment)
            .embed("apisummary")
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(d.api_summary()
            .map(|s| {
                s.iter()
                    .flat_map(|(path, methods)| {
                        methods.iter().map(move |(m, snapshot)| {
                            (format!("{m} {path}"), snapshot.api_key_required())
                        })
                    })
                    .collect()
            })
            .unwrap_or_default())
    }

    async fn delete_rest_api(&self, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .delete_rest_api()
            .rest_api_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn deploy_rest(&self, api: &str, stage: &str, description: Option<&str>) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .create_deployment()
            .rest_api_id(api)
            .stage_name(stage)
            .set_description(description.map(str::to_owned))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.id().unwrap_or_default().to_owned())
    }

    async fn patch_rest_stage(&self, api: &str, stage: &str, ops: &[Patch]) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .update_stage()
            .rest_api_id(api)
            .stage_name(stage)
            .set_patch_operations(Some(patches(ops)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn plans(&self) -> R<Vec<PlanRecord>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut position = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .restapi
                .get_usage_plans()
                .set_position(position)
                .limit(500)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|p| {
                plan_of(
                    p.id(),
                    p.name(),
                    p.description(),
                    p.api_stages(),
                    p.throttle(),
                    p.quota(),
                )
            }));
            position = next(page.position());
            if position.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn plan(&self, id: &str) -> R<PlanRecord> {
        let c = self.clients().await?;
        let p = c
            .restapi
            .get_usage_plan()
            .usage_plan_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(plan_of(
            p.id(),
            p.name(),
            p.description(),
            p.api_stages(),
            p.throttle(),
            p.quota(),
        ))
    }

    async fn plan_keys(&self, plan: &str) -> R<Vec<NamedRef>> {
        let c = self.clients().await?;
        let mut out = Vec::new();
        let mut position = None;
        for _ in 0..PAGES_MAX {
            let page = c
                .restapi
                .get_usage_plan_keys()
                .usage_plan_id(plan)
                .set_position(position)
                .limit(500)
                .send()
                .await
                .map_err(aws_failure)?;
            out.extend(page.items().iter().map(|k| NamedRef {
                id: k.id().unwrap_or_default().to_owned(),
                name: k.name().unwrap_or_default().to_owned(),
            }));
            position = next(page.position());
            if position.is_none() {
                break;
            }
        }
        Ok(out)
    }

    async fn keys(&self, with_values: bool) -> R<Vec<KeyRecord>> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .get_api_keys()
            .include_values(with_values)
            .limit(500)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .items()
            .iter()
            .map(|k| {
                key_of(
                    k.id(),
                    k.name(),
                    k.enabled(),
                    k.description(),
                    k.created_date(),
                    k.value(),
                )
            })
            .collect())
    }

    async fn key(&self, id: &str) -> R<KeyRecord> {
        let c = self.clients().await?;
        let k = c
            .restapi
            .get_api_key()
            .api_key(id)
            .include_value(true)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(key_of(
            k.id(),
            k.name(),
            k.enabled(),
            k.description(),
            k.created_date(),
            k.value(),
        ))
    }

    async fn create_key(&self, name: &str, description: Option<&str>, enabled: bool) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .create_api_key()
            .name(name)
            .set_description(description.map(str::to_owned))
            .enabled(enabled)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.id().unwrap_or_default().to_owned())
    }

    async fn patch_key(&self, id: &str, ops: &[Patch]) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .update_api_key()
            .api_key(id)
            .set_patch_operations(Some(patches(ops)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_key(&self, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .delete_api_key()
            .api_key(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_plan(
        &self,
        name: &str,
        description: Option<&str>,
        throttle: Option<Throttle>,
        quota: Option<(i64, &str)>,
        stages: &[(String, String)],
    ) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .restapi
            .create_usage_plan()
            .name(name)
            .set_description(description.map(str::to_owned))
            .set_throttle(throttle.map(|t| {
                ThrottleSettings::builder()
                    .rate_limit(t.rate)
                    .burst_limit(int32(t.burst))
                    .build()
            }))
            .set_quota(quota.map(|(limit, period)| {
                QuotaSettings::builder()
                    .limit(int32(limit))
                    .period(QuotaPeriodType::from(period))
                    .build()
            }))
            .set_api_stages(Some(
                stages
                    .iter()
                    .map(|(api, stage)| ApiStage::builder().api_id(api).stage(stage).build())
                    .collect(),
            ))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.id().unwrap_or_default().to_owned())
    }

    async fn patch_plan(&self, id: &str, ops: &[Patch]) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .update_usage_plan()
            .usage_plan_id(id)
            .set_patch_operations(Some(patches(ops)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn add_plan_key(&self, plan: &str, key: &str) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .create_usage_plan_key()
            .usage_plan_id(plan)
            .key_id(key)
            .key_type("API_KEY")
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn remove_plan_key(&self, plan: &str, key: &str) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .delete_usage_plan_key()
            .usage_plan_id(plan)
            .key_id(key)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_plan(&self, id: &str) -> R<()> {
        let c = self.clients().await?;
        c.restapi
            .delete_usage_plan()
            .usage_plan_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn usage(
        &self,
        plan: &str,
        key: Option<&str>,
        start: &str,
        end: &str,
    ) -> R<BTreeMap<String, Vec<Vec<i64>>>> {
        let c = self.clients().await?;
        let call = c
            .restapi
            .get_usage()
            .usage_plan_id(plan)
            .set_key_id(key.map(str::to_owned))
            .start_date(start)
            .end_date(end);
        let call = if key.is_none() { call.limit(500) } else { call };
        let out = call.send().await.map_err(aws_failure)?;
        Ok(out
            .items()
            .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
            .unwrap_or_default())
    }
}
