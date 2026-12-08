use shared::error::AppError;

use super::{ApiGatewayUseCases, R, Wanted, newest_first, stage_url, text, throttle_of};
use crate::{
    domain::{
        AccessLog, ApiSummary, HttpApi, HttpAuthorizer, HttpIntegration, HttpRoute, HttpStage,
        RouteThrottle,
        collate::locale_cmp,
        rules::{function_of_uri, route_arn_part},
    },
    error::{API_MISSING, ApiGatewayError, gateway},
};

impl ApiGatewayUseCases {
    /// An HTTP API with its routes, integrations, authorizers, stages, deployments, and whether
    /// API Gateway may call its functions.
    #[tracing::instrument(skip(self))]
    pub async fn get_http_api(&self, id: &str) -> R<HttpApi> {
        let api = self
            .store
            .http_api(id)
            .await
            .map_err(gateway(API_MISSING))?;
        if api.protocol.as_deref() == Some("WEBSOCKET") {
            return Err(ApiGatewayError::refused(AppError::bad_request(
                "AWS_VALIDATION_ERROR",
                "This is a WebSocket API: the console shows HTTP and REST APIs",
            )));
        }
        let missing = gateway(API_MISSING);
        let (routes, integrations, authorizers, stages, deployments) = tokio::try_join!(
            async { self.store.routes(id).await.map_err(&missing) },
            async { self.store.integrations(id).await.map_err(&missing) },
            async { self.store.authorizers(id).await.map_err(&missing) },
            async { self.store.stages(id).await.map_err(&missing) },
            async { self.store.deployments(id).await.map_err(&missing) },
        )?;

        let mut route_list: Vec<HttpRoute> = routes
            .into_iter()
            .map(|r| HttpRoute {
                id: r.id.unwrap_or_default(),
                key: r.key.unwrap_or_default(),
                integration_id: r
                    .target
                    .as_deref()
                    .and_then(|t| t.strip_prefix("integrations/"))
                    .map(str::to_owned),
                authorization_type: r.authorization_type.unwrap_or_else(|| "NONE".into()),
                authorizer_id: text(r.authorizer_id),
                scopes: r.scopes,
            })
            .collect();
        route_list.sort_by(|a, b| locale_cmp(&a.key, &b.key));

        let mut wanted = Wanted::default();
        let stage_names: Vec<String> = if stages.is_empty() {
            vec!["$default".into()]
        } else {
            stages
                .iter()
                .map(|s| s.name.clone().unwrap_or_else(|| "$default".into()))
                .collect()
        };

        let mut integration_list: Vec<HttpIntegration> = integrations
            .into_iter()
            .map(|i| {
                let used: Vec<&HttpRoute> = route_list
                    .iter()
                    .filter(|r| r.integration_id.is_some() && r.integration_id == i.id)
                    .collect();
                let function = if i.kind.as_deref() == Some("AWS_PROXY") {
                    function_of_uri(i.uri.as_deref())
                } else {
                    None
                };
                if function.is_some() {
                    wanted.want(
                        i.uri.as_deref(),
                        used.iter()
                            .flat_map(|r| {
                                stage_names
                                    .iter()
                                    .map(|s| format!("{s}/{}", route_arn_part(&r.key)))
                            })
                            .collect(),
                    );
                }
                HttpIntegration {
                    id: i.id.unwrap_or_default(),
                    kind: i.kind.unwrap_or_default(),
                    uri: text(i.uri),
                    method: text(i.method),
                    payload_version: text(i.payload_version),
                    timeout_ms: i.timeout_ms,
                    function_name: function.map(|f| f.name),
                    routes: used.iter().map(|r| r.key.clone()).collect(),
                }
            })
            .collect();
        integration_list.sort_by(|a, b| locale_cmp(&a.id, &b.id));

        let mut authorizer_list: Vec<HttpAuthorizer> = authorizers
            .into_iter()
            .map(|a| {
                let id = a.id.unwrap_or_default();
                let function = if a.kind.as_deref() == Some("REQUEST") {
                    function_of_uri(a.uri.as_deref())
                } else {
                    None
                };
                if function.is_some() {
                    wanted.want(a.uri.as_deref(), vec![format!("authorizers/{id}")]);
                }
                HttpAuthorizer {
                    routes: route_list
                        .iter()
                        .filter(|r| r.authorizer_id.as_deref() == Some(id.as_str()))
                        .map(|r| r.key.clone())
                        .collect(),
                    id,
                    name: a.name.unwrap_or_default(),
                    kind: a.kind.unwrap_or_default(),
                    identity_source: a.identity_source,
                    issuer: text(a.issuer),
                    audience: a.audience,
                    function_name: function.map(|f| f.name),
                    simple_responses: a.simple_responses.unwrap_or(false),
                    payload_version: text(a.payload_version),
                    ttl: a.ttl,
                }
            })
            .collect();
        authorizer_list.sort_by(|a, b| locale_cmp(&a.name, &b.name));

        let mut stage_list: Vec<HttpStage> = stages
            .into_iter()
            .map(|s| {
                let mut route_settings: Vec<RouteThrottle> = s
                    .route_settings
                    .into_iter()
                    .filter(|(_, rate, burst)| rate.is_some() || burst.is_some())
                    .map(|(route_key, rate, burst)| RouteThrottle {
                        route_key,
                        rate: rate.unwrap_or(0.0),
                        burst: burst.unwrap_or(0),
                    })
                    .collect();
                route_settings.sort_by(|a, b| locale_cmp(&a.route_key, &b.route_key));
                let access_log = s.access_log.and_then(|(arn, format)| {
                    let arn = arn.filter(|a| !a.is_empty())?;
                    let log_group = arn
                        .find(":log-group:")
                        .map(|i| &arn[i + ":log-group:".len()..])
                        .map(|rest| rest.split(':').next().unwrap_or_default().to_owned())
                        .filter(|g| !g.is_empty());
                    Some(AccessLog {
                        arn,
                        log_group,
                        format: text(format),
                    })
                });
                HttpStage {
                    url: stage_url(
                        &self.endpoint,
                        id,
                        "http",
                        Some(s.name.as_deref().unwrap_or("$default")),
                    ),
                    name: s.name.unwrap_or_default(),
                    auto_deploy: s.auto_deploy.unwrap_or(false),
                    deployment_id: text(s.deployment_id),
                    throttle: throttle_of(s.default_rate, s.default_burst),
                    route_settings,
                    access_log,
                    variables: s.variables,
                    updated: s.updated,
                }
            })
            .collect();
        stage_list.sort_by(|a, b| match (a.name == "$default", b.name == "$default") {
            (true, _) => std::cmp::Ordering::Less,
            (_, true) => std::cmp::Ordering::Greater,
            _ => locale_cmp(&a.name, &b.name),
        });

        let mut deployments = deployments;
        newest_first(&mut deployments);
        let functions = self.function_access(&wanted, id).await?;
        Ok(HttpApi {
            summary: ApiSummary {
                id: id.to_owned(),
                name: api.name.unwrap_or_default(),
                kind: "http".into(),
                description: text(api.description),
                url: Some(stage_url(&self.endpoint, id, "http", None)),
                aws_endpoint: text(api.endpoint),
                created: api.created,
                tags: api.tags,
            },
            cors: api.cors,
            routes: route_list,
            integrations: integration_list,
            authorizers: authorizer_list,
            stages: stage_list,
            deployments,
            functions,
        })
    }
}
