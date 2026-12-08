use super::{R, StepFunctionsUseCases};
use crate::{domain::StopInput, error::states};

/// An empty text is no value (`b.error || undefined`).
fn given(s: &str) -> Option<&str> {
    (!s.is_empty()).then_some(s)
}

impl StepFunctionsUseCases {
    #[tracing::instrument(skip(self, b), fields(arn = %b.arn))]
    pub async fn stop_execution(&self, b: &StopInput) -> R<()> {
        self.store
            .stop(&b.arn, given(&b.error), given(&b.cause))
            .await
            .map_err(states)
    }
}
