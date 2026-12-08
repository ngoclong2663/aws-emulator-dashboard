use super::{MAX_TEXT, R, StepFunctionsUseCases};
use crate::{
    domain::{TestStateInput, TestStateResult, rules::cap},
    error::states,
};

impl StepFunctionsUseCases {
    /// Runs one state with an input (TestState).
    #[tracing::instrument(skip(self, b))]
    pub async fn test_state(&self, b: &TestStateInput) -> R<TestStateResult> {
        let r = self
            .store
            .test_state(&b.state, &b.input, &b.role_arn)
            .await
            .map_err(states)?;
        Ok(TestStateResult {
            status: r.status.unwrap_or_default(),
            output: cap(r.output, MAX_TEXT),
            error: r.error,
            cause: cap(r.cause, MAX_TEXT),
            next_state: r.next_state,
        })
    }
}
