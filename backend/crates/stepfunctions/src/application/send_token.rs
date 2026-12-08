use super::{R, StepFunctionsUseCases};
use crate::{domain::TokenInput, error::states};

fn given(s: &str) -> Option<&str> {
    (!s.is_empty()).then_some(s)
}

impl StepFunctionsUseCases {
    /// Answers a task that waits for a callback. The token is never logged.
    #[tracing::instrument(skip_all)]
    pub async fn send_token(&self, b: &TokenInput) -> R<()> {
        match b {
            TokenInput::Success { token, output } => self.store.send_success(token, output).await,
            TokenInput::Failure {
                token,
                error,
                cause,
            } => {
                self.store
                    .send_failure(token, given(error), given(cause))
                    .await
            }
        }
        .map_err(states)
    }
}
