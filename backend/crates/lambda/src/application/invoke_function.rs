use serde_json::Value;

use super::LambdaUseCases;
use crate::{domain::InvokeResult, error::LambdaError};

impl LambdaUseCases {
    /// The event's size is checked at the edge.
    #[tracing::instrument(skip(self, event))]
    pub async fn invoke_function(
        &self,
        name: &str,
        event: &Value,
    ) -> Result<InvokeResult, LambdaError> {
        let payload = serde_json::to_vec(event).unwrap_or_default();
        self.store.invoke(name, payload).await
    }
}
