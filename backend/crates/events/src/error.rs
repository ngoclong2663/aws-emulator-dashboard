use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

#[derive(Debug, thiserror::Error)]
pub enum EventsError {
    #[error(transparent)]
    Aws(AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the event bus does not exist")]
    BusNotFound,
    #[error("the rule does not exist")]
    RuleNotFound,
    #[error("the rule has no such target")]
    TargetNotFound,
    #[error("the schedule does not exist")]
    ScheduleNotFound,
    #[error("the schedule group does not exist")]
    GroupNotFound,
    /// `PutEvents` succeeded as a call, and refused the event.
    #[error("{0}")]
    Refused(String),
}

/// EventBridge calls everything missing ResourceNotFoundException, and other services use that name
/// too.
impl From<AwsFailure> for EventsError {
    fn from(f: AwsFailure) -> Self {
        if f.code.as_deref() != Some("ResourceNotFoundException") {
            return Self::Aws(f);
        }
        if f.message.starts_with("Event bus ") {
            Self::BusNotFound
        } else if f.message.starts_with("Schedule") {
            Self::ScheduleNotFound
        } else {
            Self::RuleNotFound
        }
    }
}

impl From<EventsError> for AppError {
    fn from(err: EventsError) -> Self {
        let message = err.to_string();
        // The messages above, as sentences.
        let text = |s: &str| s.replacen("the ", "The ", 1);
        match err {
            EventsError::Aws(f) => f.into(),
            EventsError::Emulator(e) => e.into(),
            EventsError::BusNotFound => AppError::not_found("BUS_NOT_FOUND", text(&message)),
            EventsError::RuleNotFound => AppError::not_found("RULE_NOT_FOUND", text(&message)),
            EventsError::TargetNotFound => AppError::not_found("TARGET_NOT_FOUND", text(&message)),
            EventsError::ScheduleNotFound => {
                AppError::not_found("SCHEDULE_NOT_FOUND", text(&message))
            }
            EventsError::GroupNotFound => {
                AppError::not_found("SCHEDULE_GROUP_NOT_FOUND", text(&message))
            }
            EventsError::Refused(reason) => AppError::bad_request("INVALID_EVENT", reason),
        }
    }
}
