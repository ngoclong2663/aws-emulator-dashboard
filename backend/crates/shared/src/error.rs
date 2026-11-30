//! The `/api/v1` error contract: `{ "error": { "code", "message", "details" } }`.
//! The frontend branches on `code`, so codes match the Next.js Route Handlers exactly.

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Serialize;
use serde_json::{Map, Value, json};

#[derive(Debug)]
pub struct AppError {
    pub status: StatusCode,
    pub code: &'static str,
    pub message: String,
    /// Boxed: every handler returns this type, and a `Value` would make it large.
    pub details: Option<Box<Value>>,
    /// Root cause: logged for server errors, never sent to the client.
    pub source: Option<anyhow::Error>,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    error: ErrorPayload<'a>,
}

#[derive(Serialize)]
struct ErrorPayload<'a> {
    code: &'a str,
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<&'a Value>,
}

impl AppError {
    pub fn new(status: StatusCode, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            status,
            code,
            message: message.into(),
            details: None,
            source: None,
        }
    }

    pub fn with_details(mut self, details: Value) -> Self {
        self.details = Some(Box::new(details));
        self
    }

    pub fn with_source(mut self, source: impl Into<anyhow::Error>) -> Self {
        self.source = Some(source.into());
        self
    }

    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, code, message)
    }
    pub fn not_found(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, code, message)
    }
    pub fn conflict(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, code, message)
    }
    pub fn unavailable(code: &'static str, message: impl Into<String>) -> Self {
        Self::new(StatusCode::SERVICE_UNAVAILABLE, code, message)
    }
    pub fn internal(source: impl Into<anyhow::Error>) -> Self {
        Self::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "INTERNAL_ERROR",
            "Internal server error",
        )
        .with_source(source)
    }

    /// A validation failure from a domain rule, without details.
    pub fn validation(message: impl Into<String>) -> Self {
        Self::bad_request("VALIDATION_FAILED", message)
    }

    /// A validation failure tied to one request field: `details.fields.<field>`.
    pub fn field(field: &str, message: impl Into<String>) -> Self {
        let message = message.into();
        Self::bad_request("VALIDATION_FAILED", message.clone())
            .with_details(json!({ "fields": { field: [message] } }))
    }

    /// A validation failure about the request as a whole: `details.form`.
    pub fn form(message: impl Into<String>) -> Self {
        let message = message.into();
        Self::bad_request("VALIDATION_FAILED", message.clone())
            .with_details(json!({ "fields": {}, "form": [message] }))
    }

    /// Field errors from the `validator` crate, in the same shape as the Zod errors of the Next.js layer.
    pub fn from_validation(errors: validator::ValidationErrors) -> Self {
        let mut fields = Map::new();
        let mut first: Option<String> = None;
        for (field, errs) in errors.field_errors() {
            let messages: Vec<String> = errs
                .iter()
                .map(|e| {
                    e.message
                        .as_ref()
                        .map(|m| m.to_string())
                        .unwrap_or_else(|| format!("{field} is invalid"))
                })
                .collect();
            if first.is_none() {
                first = messages.first().cloned();
            }
            fields.insert(camel_case(field.as_ref()), json!(messages));
        }
        Self::bad_request(
            "VALIDATION_FAILED",
            first.unwrap_or_else(|| "Request validation failed".into()),
        )
        .with_details(json!({ "fields": fields }))
    }
}

/// Rust field names are snake_case; the JSON contract is camelCase.
fn camel_case(field: &str) -> String {
    let mut out = String::with_capacity(field.len());
    let mut upper = false;
    for c in field.chars() {
        if c == '_' {
            upper = true;
        } else if upper {
            out.extend(c.to_uppercase());
            upper = false;
        } else {
            out.push(c);
        }
    }
    out
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        if self.status.is_server_error() {
            tracing::error!(code = self.code, error = ?self.source, "request failed");
        } else {
            tracing::debug!(code = self.code, message = %self.message, "request rejected");
        }
        let body = ErrorBody {
            error: ErrorPayload {
                code: self.code,
                message: &self.message,
                details: self.details.as_deref(),
            },
        };
        (self.status, Json(body)).into_response()
    }
}

#[cfg(test)]
mod tests {
    use super::camel_case;

    #[test]
    fn field_names_are_camel_case() {
        assert_eq!(camel_case("receipt_handles"), "receiptHandles");
        assert_eq!(camel_case("name"), "name");
    }
}
