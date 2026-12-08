use super::{R, StepFunctionsUseCases};
use crate::error::states;

impl StepFunctionsUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_machine(&self, arn: &str) -> R<()> {
        self.store.delete(arn).await.map_err(states)
    }
}
