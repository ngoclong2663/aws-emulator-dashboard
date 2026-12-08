//! API Gateway errors, mapped as `web/src/server/apigateway/shared.ts` does.

use lambda::error::LambdaError;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
    zod::js_trim,
};

#[derive(Debug, thiserror::Error)]
pub enum ApiGatewayError {
    /// A call whose refusals aren't the module's: the shared mapping.
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    /// A Lambda call that names one function (`lambdaCall`).
    #[error(transparent)]
    Lambda(LambdaError),
    /// Already decided: the code and message the console answers.
    #[error("{0}")]
    Refused(AppError),
}

/// What a NotFoundException meant when the message names neither the API nor the stage.
#[derive(Debug, Clone, Copy)]
pub struct Missing {
    pub code: &'static str,
    pub message: &'static str,
}

pub const API_MISSING: Missing = Missing {
    code: "API_NOT_FOUND",
    message: "The API does not exist",
};
pub const ROUTE_MISSING: Missing = Missing {
    code: "ROUTE_NOT_FOUND",
    message: "The route does not exist",
};
pub const INTEGRATION_MISSING: Missing = Missing {
    code: "INTEGRATION_NOT_FOUND",
    message: "The integration does not exist",
};
pub const AUTHORIZER_MISSING: Missing = Missing {
    code: "AUTHORIZER_NOT_FOUND",
    message: "The authorizer does not exist",
};
pub const STAGE_MISSING: Missing = Missing {
    code: "STAGE_NOT_FOUND",
    message: "The stage does not exist",
};
pub const KEY_MISSING: Missing = Missing {
    code: "KEY_NOT_FOUND",
    message: "The API key does not exist",
};
pub const PLAN_MISSING: Missing = Missing {
    code: "PLAN_NOT_FOUND",
    message: "The usage plan does not exist",
};

impl ApiGatewayError {
    /// The AWS error code of a failed call, if it was one.
    pub fn aws_code(&self) -> Option<&str> {
        match self {
            Self::Aws(f) => f.code.as_deref(),
            _ => None,
        }
    }

    pub fn refused(error: AppError) -> Self {
        Self::Refused(error)
    }
}

impl From<LambdaError> for ApiGatewayError {
    fn from(err: LambdaError) -> Self {
        match err {
            LambdaError::Aws(f) => Self::Aws(f),
            LambdaError::Emulator(e) => Self::Emulator(e),
            other => Self::Lambda(other),
        }
    }
}

fn first_line(message: &str) -> String {
    js_trim(message.split('\n').next().unwrap_or_default()).to_owned()
}

fn or_refused(message: String) -> String {
    if message.is_empty() {
        "API Gateway refused the request".into()
    } else {
        message
    }
}

fn contains_ci(text: &str, part: &str) -> bool {
    text.to_lowercase().contains(&part.to_lowercase())
}

/// `gateway(work, missing)`: API Gateway answers NotFoundException for every kind of thing; its
/// message says when it was the API or the stage, otherwise it was what the call named.
pub fn gateway(missing: Missing) -> impl Fn(ApiGatewayError) -> ApiGatewayError {
    move |err| {
        let ApiGatewayError::Aws(f) = &err else {
            return err;
        };
        let message = first_line(&f.message);
        let refused = match f.code.as_deref() {
            Some("NotFoundException") => {
                let m = if contains_ci(&message, "Invalid API identifier") {
                    API_MISSING
                } else if contains_ci(&message, "Invalid stage identifier") {
                    STAGE_MISSING
                } else {
                    missing
                };
                AppError::not_found(m.code, m.message)
            }
            Some("ConflictException") => {
                let lower = message.to_lowercase();
                if route_exists(&lower) {
                    AppError::conflict("ROUTE_EXISTS", message)
                } else if contains_ci(
                    &message,
                    "Cannot delete Integration because it is referenced",
                ) {
                    AppError::conflict("INTEGRATION_IN_USE", message)
                } else if stage_exists(&lower) {
                    AppError::conflict("STAGE_EXISTS", "A stage with this name already exists")
                } else {
                    AppError::bad_request("AWS_VALIDATION_ERROR", or_refused(message))
                }
            }
            Some("BadRequestException") => {
                AppError::bad_request("AWS_VALIDATION_ERROR", or_refused(message))
            }
            _ => return err,
        };
        ApiGatewayError::Refused(refused)
    }
}

/// `/^Route with key .+ already exists/i`.
fn route_exists(lower: &str) -> bool {
    let Some(rest) = lower.strip_prefix("route with key ") else {
        return false;
    };
    rest.char_indices()
        .skip(1)
        .any(|(i, _)| rest[i..].starts_with(" already exists"))
}

/// `/stage .*already exist/i`.
fn stage_exists(lower: &str) -> bool {
    lower
        .match_indices("stage ")
        .any(|(i, _)| lower[i + "stage ".len()..].contains("already exist"))
}

impl From<ApiGatewayError> for AppError {
    fn from(err: ApiGatewayError) -> Self {
        match err {
            ApiGatewayError::Aws(f) => f.into(),
            ApiGatewayError::Emulator(e) => e.into(),
            ApiGatewayError::Lambda(e) => e.into(),
            ApiGatewayError::Refused(e) => e,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mapped(code: &str, message: &str, missing: Missing) -> AppError {
        let err = ApiGatewayError::Aws(AwsFailure {
            code: Some(code.to_owned()),
            status: Some(400),
            message: message.to_owned(),
            network: false,
        });
        gateway(missing)(err).into()
    }

    #[test]
    fn maps_api_gateway_refusals() {
        let cases = [
            (
                "NotFoundException",
                "Invalid API identifier specified 000000000000:nope",
                ROUTE_MISSING,
                "API_NOT_FOUND",
            ),
            (
                "NotFoundException",
                "Invalid stage identifier specified",
                ROUTE_MISSING,
                "STAGE_NOT_FOUND",
            ),
            (
                "NotFoundException",
                "Invalid Route identifier specified",
                ROUTE_MISSING,
                "ROUTE_NOT_FOUND",
            ),
            (
                "ConflictException",
                "Route with key GET /items/{id} already exists for this API",
                API_MISSING,
                "ROUTE_EXISTS",
            ),
            (
                "ConflictException",
                "Cannot delete Integration because it is referenced by the following Routes: [x]",
                API_MISSING,
                "INTEGRATION_IN_USE",
            ),
            (
                "ConflictException",
                "Stage already exists",
                API_MISSING,
                "STAGE_EXISTS",
            ),
            (
                "ConflictException",
                "Something else",
                API_MISSING,
                "AWS_VALIDATION_ERROR",
            ),
            (
                "ConflictException",
                "Stage dev already exists",
                API_MISSING,
                "STAGE_EXISTS",
            ),
            (
                "BadRequestException",
                "Invalid route key",
                API_MISSING,
                "AWS_VALIDATION_ERROR",
            ),
        ];
        for (code, message, missing, want) in cases {
            assert_eq!(
                mapped(code, message, missing).code,
                want,
                "{code}: {message}"
            );
        }
        let e = mapped("ConflictException", "Stage dev already exists", API_MISSING);
        assert_eq!(e.message, "A stage with this name already exists");
        assert_eq!(
            mapped("BadRequestException", "", API_MISSING).message,
            "API Gateway refused the request"
        );
        assert_eq!(
            mapped("TooManyRequestsException", "slow", API_MISSING).code,
            "AWS_CLIENT_ERROR"
        );
    }
}
