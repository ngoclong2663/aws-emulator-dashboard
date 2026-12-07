use serde_json::json;
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::rules;

/// Which missing thing a `NotFoundException` means for the call.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Missing {
    Zone,
    HealthCheck,
}

#[derive(Debug, thiserror::Error)]
pub enum Route53Error {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The hosted zone does not exist")]
    ZoneNotFound,
    #[error("The health check does not exist")]
    HealthCheckNotFound,
    #[error("A record uses this health check: remove it from the record first")]
    HealthCheckInUse,
    #[error("{0}")]
    InvalidChange(String),
    #[error("{name} isn't in the zone {zone}")]
    NotInZone { name: String, zone: String },
    #[error("{0}")]
    Internal(String),
}

impl Route53Error {
    /// Route 53's errors, in the console's words.
    pub fn worded(self, missing: Missing) -> Self {
        let Self::Aws(f) = self else {
            return self;
        };
        match f.code.as_deref().unwrap_or_default() {
            "NoSuchHostedZone" => Self::ZoneNotFound,
            "NoSuchHealthCheck" => Self::HealthCheckNotFound,
            "HealthCheckInUse" => Self::HealthCheckInUse,
            "InvalidChangeBatch" | "InvalidInput" | "InvalidArgument" => {
                Self::InvalidChange(rules::change_message(&f.message))
            }
            "NotFoundException" if missing == Missing::Zone => Self::ZoneNotFound,
            "NotFoundException" => Self::HealthCheckNotFound,
            _ => Self::Aws(f),
        }
    }
}

impl From<Route53Error> for AppError {
    fn from(err: Route53Error) -> Self {
        let message = err.to_string();
        match err {
            Route53Error::Aws(f) => f.into(),
            Route53Error::Emulator(e) => e.into(),
            Route53Error::ZoneNotFound => AppError::not_found("ZONE_NOT_FOUND", message),
            Route53Error::HealthCheckNotFound => {
                AppError::not_found("HEALTH_CHECK_NOT_FOUND", message)
            }
            Route53Error::HealthCheckInUse => AppError::conflict("HEALTH_CHECK_IN_USE", message),
            Route53Error::InvalidChange(_) => AppError::bad_request("INVALID_CHANGE", message),
            Route53Error::NotInZone { zone, .. } => {
                AppError::bad_request("AWS_VALIDATION_ERROR", message)
                    .with_details(json!({ "fields": { "name": [format!("A name in {zone}")] } }))
            }
            Route53Error::Internal(m) => AppError::internal(anyhow_free(m)),
        }
    }
}

/// An error with this message, for a 500.
fn anyhow_free(message: String) -> std::io::Error {
    std::io::Error::other(message)
}
