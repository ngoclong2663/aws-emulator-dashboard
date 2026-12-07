use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::rules;

#[derive(Debug, thiserror::Error)]
pub enum SnsError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("The topic does not exist")]
    TopicNotFound,
    #[error("The subscription does not exist")]
    SubscriptionNotFound,
    /// SNS refused the message or the change, in its words.
    #[error("{0}")]
    Invalid(String),
}

/// What a missing resource is, for the calls about one topic or one subscription.
#[derive(Debug, Clone, Copy)]
pub enum Missing {
    Topic,
    Subscription,
}

impl SnsError {
    /// SNS calls a missing topic or subscription NotFound, which the shared mapping takes for an
    /// S3 object.
    pub fn about(self, missing: Missing) -> Self {
        let Self::Aws(f) = self else {
            return self;
        };
        match f.code.as_deref() {
            Some("NotFound" | "NotFoundException") => match missing {
                Missing::Topic => Self::TopicNotFound,
                Missing::Subscription => Self::SubscriptionNotFound,
            },
            Some(
                "InvalidParameter"
                | "InvalidParameterException"
                | "InvalidParameterValue"
                | "InvalidParameterValueException",
            ) => Self::Invalid(rules::refusal(&f.message)),
            _ => Self::Aws(f),
        }
    }
}

impl From<SnsError> for AppError {
    fn from(err: SnsError) -> Self {
        let message = err.to_string();
        match err {
            SnsError::Aws(f) => f.into(),
            SnsError::Emulator(e) => e.into(),
            SnsError::TopicNotFound => AppError::not_found("TOPIC_NOT_FOUND", message),
            SnsError::SubscriptionNotFound => {
                AppError::not_found("SUBSCRIPTION_NOT_FOUND", message)
            }
            SnsError::Invalid(reason) => AppError::bad_request("INVALID_MESSAGE", reason),
        }
    }
}
