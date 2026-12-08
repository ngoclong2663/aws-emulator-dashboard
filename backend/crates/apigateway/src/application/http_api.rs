use super::{ApiGatewayUseCases, R};
use crate::{
    domain::{HttpApiInput, StageFields},
    error::{API_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// Creates an HTTP API (with a `$default` stage when asked), or changes its name, description
    /// and CORS. The API's ID.
    #[tracing::instrument(skip(self, b))]
    pub async fn put_http_api(&self, b: &HttpApiInput) -> R<String> {
        let missing = gateway(API_MISSING);
        let Some(id) = &b.id else {
            let description = Some(b.description.as_str()).filter(|d| !d.is_empty());
            let id = self
                .store
                .create_http_api(&b.name, description, b.cors.as_ref())
                .await
                .map_err(&missing)?;
            if b.default_stage {
                let stage = StageFields {
                    name: "$default".into(),
                    auto_deploy: true,
                    default_throttle: None,
                    route_settings: None,
                    access_log: None,
                    variables: None,
                };
                self.store
                    .create_stage(&id, &stage)
                    .await
                    .map_err(&missing)?;
            }
            return Ok(id);
        };
        self.store
            .update_http_api(id, &b.name, &b.description, b.cors.as_ref())
            .await
            .map_err(&missing)?;
        if b.cors.is_none() {
            let api = self.store.http_api(id).await.map_err(&missing)?;
            if api.cors.is_some() {
                self.store.delete_cors(id).await.map_err(&missing)?;
            }
        }
        Ok(id.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_http_api(&self, id: &str) -> R<()> {
        self.store
            .delete_http_api(id)
            .await
            .map_err(gateway(API_MISSING))
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_rest_api(&self, id: &str) -> R<()> {
        self.store
            .delete_rest_api(id)
            .await
            .map_err(gateway(API_MISSING))
    }
}
