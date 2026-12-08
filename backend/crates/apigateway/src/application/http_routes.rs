use super::{ApiGatewayUseCases, R};
use crate::{
    domain::{RouteFields, RouteInput},
    error::{API_MISSING, ROUTE_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// Creates or changes a route: its key, integration and authorization. The route's ID.
    #[tracing::instrument(skip(self, b))]
    pub async fn put_route(&self, b: &RouteInput) -> R<String> {
        let target = b
            .integration_id
            .as_ref()
            .map(|i| format!("integrations/{i}"));
        let jwt = b.authorization_type == "JWT";
        let authorizer_id = if b.authorization_type == "NONE" {
            None
        } else {
            b.authorizer_id.clone()
        };
        let Some(id) = &b.id else {
            let fields = RouteFields {
                route_key: b.key.clone(),
                target,
                authorization_type: b.authorization_type.clone(),
                authorizer_id,
                scopes: jwt.then(|| b.scopes.clone()),
            };
            return self
                .store
                .create_route(&b.api_id, &fields)
                .await
                .map_err(gateway(API_MISSING));
        };
        let fields = RouteFields {
            route_key: b.key.clone(),
            target: Some(target.unwrap_or_default()),
            authorization_type: b.authorization_type.clone(),
            authorizer_id,
            scopes: Some(if jwt { b.scopes.clone() } else { vec![] }),
        };
        self.store
            .update_route(&b.api_id, id, &fields)
            .await
            .map_err(gateway(ROUTE_MISSING))?;
        Ok(id.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_route(&self, api_id: &str, id: &str) -> R<()> {
        self.store
            .delete_route(api_id, id)
            .await
            .map_err(gateway(ROUTE_MISSING))
    }
}
