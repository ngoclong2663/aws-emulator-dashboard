use std::collections::{BTreeMap, BTreeSet};

use futures::future::try_join_all;

use super::{ApiGatewayUseCases, R, Wanted, newest_first, stage_url, text};
use crate::{
    domain::{
        ApiSummary, Deployment, MethodThrottle, PlanRef, RestApi, RestAuthorizer, RestIntegration,
        RestMethod, RestResource, RestStage,
        collate::{js_cmp, locale_cmp},
        rules::{function_of_uri, settings_path},
    },
    error::{API_MISSING, ApiGatewayError, gateway},
};

impl ApiGatewayUseCases {
    /// A REST API with its resource tree, authorizers, stages (and what their deployments hold),
    /// deployments, usage plans, and whether API Gateway may call its functions.
    #[tracing::instrument(skip(self))]
    pub async fn get_rest_api(&self, id: &str) -> R<RestApi> {
        let api = self
            .store
            .rest_api(id)
            .await
            .map_err(gateway(API_MISSING))?;
        let missing = gateway(API_MISSING);
        let (resources, authorizers, stages, deployments, plans) = tokio::try_join!(
            async { self.store.resources(id).await.map_err(&missing) },
            async { self.store.rest_authorizers(id).await.map_err(&missing) },
            async { self.store.rest_stages(id).await.map_err(&missing) },
            async { self.store.rest_deployments(id).await.map_err(&missing) },
            self.all_plans(),
        )?;

        let mut wanted = Wanted::default();
        let stage_names: Vec<String> = if stages.is_empty() {
            vec!["*".into()]
        } else {
            stages
                .iter()
                .map(|s| s.name.clone().unwrap_or_default())
                .collect()
        };

        let mut resource_list: Vec<RestResource> = resources
            .into_iter()
            .map(|r| {
                let path = r.path.clone().unwrap_or_else(|| "/".into());
                let mut methods: Vec<RestMethod> = r
                    .methods
                    .into_iter()
                    .map(|m| {
                        let i = m.integration;
                        let function = i.as_ref().and_then(|i| {
                            matches!(i.kind.as_deref(), Some("AWS_PROXY" | "AWS"))
                                .then(|| function_of_uri(i.uri.as_deref()))
                                .flatten()
                        });
                        if function.is_some() {
                            wanted.want(
                                i.as_ref().and_then(|i| i.uri.as_deref()),
                                stage_names
                                    .iter()
                                    .map(|s| format!("{s}/{}{path}", m.method))
                                    .collect(),
                            );
                        }
                        RestMethod {
                            method: m.method,
                            authorization_type: m
                                .authorization_type
                                .unwrap_or_else(|| "NONE".into()),
                            authorizer_id: text(m.authorizer_id),
                            api_key_required: m.api_key_required.unwrap_or(false),
                            integration: i.map(|i| RestIntegration {
                                kind: i.kind.unwrap_or_default(),
                                uri: text(i.uri),
                                http_method: text(i.http_method),
                                function_name: function.map(|f| f.name),
                            }),
                        }
                    })
                    .collect();
                methods.sort_by(|a, b| locale_cmp(&a.method, &b.method));
                RestResource {
                    id: r.id.unwrap_or_default(),
                    path,
                    parent_id: text(r.parent_id),
                    methods,
                }
            })
            .collect();
        resource_list.sort_by(|a, b| locale_cmp(&a.path, &b.path));

        let mut authorizer_list: Vec<RestAuthorizer> = authorizers
            .into_iter()
            .map(|a| {
                let id = a.id.unwrap_or_default();
                let function = if matches!(a.kind.as_deref(), Some("TOKEN" | "REQUEST")) {
                    function_of_uri(a.uri.as_deref())
                } else {
                    None
                };
                if function.is_some() {
                    wanted.want(a.uri.as_deref(), vec![format!("authorizers/{id}")]);
                }
                RestAuthorizer {
                    id,
                    name: a.name.unwrap_or_default(),
                    kind: a.kind.unwrap_or_default(),
                    identity_source: text(a.identity_source),
                    function_name: function.map(|f| f.name),
                    provider_arns: a.provider_arns,
                    ttl: a.ttl,
                }
            })
            .collect();
        authorizer_list.sort_by(|a, b| locale_cmp(&a.name, &b.name));

        // What each stage's deployment holds, and which of its methods need an API key there.
        let deployment_ids: BTreeSet<String> = stages
            .iter()
            .filter_map(|s| s.deployment_id.clone().filter(|d| !d.is_empty()))
            .collect();
        let summaries = try_join_all(deployment_ids.into_iter().map(|d| async move {
            let all = self.store.deployed_methods(id, &d).await?;
            let mut methods: Vec<String> = all.iter().map(|(k, _)| k.clone()).collect();
            methods.sort_by(|a, b| js_cmp(a, b));
            let mut key_required: Vec<String> = all
                .iter()
                .filter(|(_, needs)| *needs)
                .map(|(k, _)| k.clone())
                .collect();
            key_required.sort_by(|a, b| js_cmp(a, b));
            Ok::<_, ApiGatewayError>((d, (methods, key_required)))
        }))
        .await?;
        let deployed: BTreeMap<String, (Vec<String>, Vec<String>)> =
            summaries.into_iter().collect();

        let mut stage_list: Vec<RestStage> = stages
            .into_iter()
            .map(|s| {
                let name = s.name.unwrap_or_default();
                let mut method_settings: Vec<MethodThrottle> = s
                    .method_settings
                    .into_iter()
                    .map(|(path, rate, burst)| MethodThrottle {
                        path: settings_path(&path),
                        rate,
                        burst,
                    })
                    .collect();
                method_settings.sort_by(|a, b| locale_cmp(&a.path, &b.path));
                let held = s
                    .deployment_id
                    .as_deref()
                    .filter(|d| !d.is_empty())
                    .and_then(|d| deployed.get(d));
                RestStage {
                    url: stage_url(&self.endpoint, id, "rest", Some(&name)),
                    name,
                    deployment_id: text(s.deployment_id),
                    variables: s.variables,
                    method_settings,
                    created: s.created,
                    updated: s.updated,
                    deployed: held.map(|h| h.0.clone()).unwrap_or_default(),
                    key_required: held.map(|h| h.1.clone()).unwrap_or_default(),
                }
            })
            .collect();
        stage_list.sort_by(|a, b| locale_cmp(&a.name, &b.name));

        let mut deployments: Vec<Deployment> = deployments
            .into_iter()
            .map(|d| Deployment {
                id: d.id.unwrap_or_default(),
                status: None,
                auto_deployed: false,
                created: d.created,
                description: text(d.description),
            })
            .collect();
        newest_first(&mut deployments);

        let plan_refs: Vec<PlanRef> = plans
            .into_iter()
            .filter(|p| p.api_stages.iter().any(|(a, _)| a == id))
            .map(|p| PlanRef {
                stages: p
                    .api_stages
                    .iter()
                    .filter(|(a, _)| a == id)
                    .map(|(_, s)| s.clone())
                    .collect(),
                id: p.id,
                name: p.name,
                throttle: p.throttle,
                quota: p.quota,
                keys: p.keys,
            })
            .collect();

        let functions = self.function_access(&wanted, id).await?;
        Ok(RestApi {
            summary: ApiSummary {
                id: id.to_owned(),
                name: api.name.unwrap_or_default(),
                kind: "rest".into(),
                description: text(api.description),
                url: Some(stage_url(&self.endpoint, id, "rest", None)),
                aws_endpoint: Some(format!(
                    "https://{id}.execute-api.{}.amazonaws.com",
                    self.region
                )),
                created: api.created,
                tags: api.tags,
            },
            endpoint_type: api.endpoint_type,
            api_key_source: text(api.api_key_source),
            policy: api
                .policy
                .filter(|p| !p.is_empty())
                .map(|p| p.replace("\\\"", "\"")),
            resources: resource_list,
            authorizers: authorizer_list,
            stages: stage_list,
            deployments,
            plans: plan_refs,
            functions,
        })
    }
}
