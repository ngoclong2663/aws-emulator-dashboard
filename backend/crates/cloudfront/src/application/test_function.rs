use serde_json::Value;

use super::CloudFrontUseCases;
use crate::{
    domain::{FunctionTest, FunctionTestInput, rules},
    error::CloudFrontError,
};

impl CloudFrontUseCases {
    /// Runs the function's development stage on a made-up viewer event, as CloudFront's console
    /// does.
    #[tracing::instrument(skip(self))]
    pub async fn test_function(
        &self,
        input: &FunctionTestInput,
    ) -> Result<FunctionTest, CloudFrontError> {
        let work = async {
            let etag = self.store.function_etag(&input.name).await?;
            let event = rules::function_event(&input.event, &input.method, &input.uri);
            let bytes = serde_json::to_vec(&event).unwrap_or_default();
            let r = self
                .store
                .test_function(&input.name, etag.as_deref(), bytes)
                .await?;
            let output = match r.output.as_deref().filter(|o| !o.is_empty()) {
                Some(text) => {
                    serde_json::from_str(text).unwrap_or_else(|_| Value::String(text.to_owned()))
                }
                None => Value::Null,
            };
            let utilization = r
                .utilization
                .as_deref()
                .filter(|u| !u.is_empty())
                .and_then(rules::parse_float)
                .filter(|u| u.is_finite());
            Ok(FunctionTest {
                output,
                error: r.error.filter(|e| !e.is_empty()),
                utilization,
                logs: r.logs,
            })
        };
        work.await.map_err(CloudFrontError::worded)
    }
}
