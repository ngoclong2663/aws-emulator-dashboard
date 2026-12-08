use super::{ApiGatewayUseCases, R};
use crate::{
    domain::{Patch, RestStageInput, explain::js_string},
    error::{STAGE_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// Sets or clears the throttle of every method on a REST API's stage (`*/*`).
    #[tracing::instrument(skip(self, b))]
    pub async fn put_rest_stage(&self, b: &RestStageInput) -> R<()> {
        let missing = gateway(STAGE_MISSING);
        let stage = self
            .store
            .rest_stage(&b.id, &b.stage)
            .await
            .map_err(&missing)?;
        let has_all = stage.method_settings.iter().any(|(k, _, _)| k == "*/*");
        if b.throttle.is_none() && !has_all {
            return Ok(());
        }
        let ops = match b.throttle {
            Some(t) => vec![
                Patch::replace("/*/*/throttling/rateLimit", js_string(t.rate)),
                Patch::replace("/*/*/throttling/burstLimit", t.burst.to_string()),
            ],
            None => vec![Patch::remove("/*/*", None)],
        };
        self.store
            .patch_rest_stage(&b.id, &b.stage, &ops)
            .await
            .map_err(&missing)
    }
}
