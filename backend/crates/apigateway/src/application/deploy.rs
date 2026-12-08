use super::{ApiGatewayUseCases, R};
use crate::{
    domain::DeployInput,
    error::{API_MISSING, STAGE_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// Deploys an HTTP or REST API to a stage. The deployment's ID.
    #[tracing::instrument(skip(self, b))]
    pub async fn deploy(&self, b: &DeployInput) -> R<String> {
        let description = Some(b.description.as_str()).filter(|d| !d.is_empty());
        if b.kind == "http" {
            return self
                .store
                .deploy_http(&b.id, &b.stage, description)
                .await
                .map_err(gateway(STAGE_MISSING));
        }
        self.store
            .deploy_rest(&b.id, &b.stage, description)
            .await
            .map_err(gateway(API_MISSING))
    }
}
