use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum LogsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The log group does not exist")]
    GroupNotFound,
    #[error("The metric filter does not exist")]
    FilterNotFound,
    /// An Insights query that failed, was cancelled or timed out.
    #[error("{message}")]
    QueryEnded { message: String, query_id: String },
    #[error("The query is still running")]
    QueryRunning { query_id: String },
}

/// The first line of the service's message, or `fallback`.
fn first_line(message: &str, fallback: &str) -> String {
    let line = js_trim(message.split('\n').next().unwrap_or_default());
    if line.is_empty() {
        fallback.to_owned()
    } else {
        line.to_owned()
    }
}

impl From<LogsError> for AppError {
    fn from(err: LogsError) -> Self {
        let message = err.to_string();
        match err {
            LogsError::Aws(f) => match f.code.as_deref().unwrap_or_default() {
                "ResourceNotFoundException" => {
                    AppError::not_found("LOG_GROUP_NOT_FOUND", "The log group does not exist")
                }
                "MalformedQueryException" | "InvalidParameterException" => AppError::bad_request(
                    "INVALID_PATTERN",
                    first_line(&f.message, "CloudWatch Logs refused the pattern"),
                ),
                "LimitExceededException" => AppError::bad_request(
                    "AWS_VALIDATION_ERROR",
                    first_line(&f.message, "Too many filters"),
                ),
                _ => f.into(),
            },
            LogsError::Emulator(e) => e.into(),
            LogsError::GroupNotFound => AppError::not_found("LOG_GROUP_NOT_FOUND", message),
            LogsError::FilterNotFound => AppError::not_found("METRIC_FILTER_NOT_FOUND", message),
            LogsError::QueryEnded { query_id, .. } => {
                AppError::bad_request("INVALID_PATTERN", message)
                    .with_details(json!({ "queryId": query_id }))
            }
            LogsError::QueryRunning { query_id } => AppError::new(
                axum::http::StatusCode::GATEWAY_TIMEOUT,
                "QUERY_TIMEOUT",
                message,
            )
            .with_details(json!({ "queryId": query_id })),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::first_line;

    #[test]
    fn keeps_the_first_line() {
        assert_eq!(first_line("bad\nmore", "x"), "bad");
        assert_eq!(first_line(" ", "x"), "x");
    }
}
