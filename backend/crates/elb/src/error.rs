use serde_json::{Map, Value, json};
use shared::{
    aws::{AwsFailure, EmulatorFilesError},
    error::AppError,
};

use crate::domain::checks::Problem;

#[derive(Debug, thiserror::Error)]
pub enum ElbError {
    #[error(transparent)]
    Aws(#[from] AwsFailure),
    #[error(transparent)]
    Emulator(#[from] EmulatorFilesError),
    #[error("the load balancer does not exist")]
    LoadBalancerNotFound,
    #[error("the target group does not exist")]
    TargetGroupNotFound,
    #[error("the listener does not exist")]
    ListenerNotFound,
    #[error("the rule does not exist")]
    RuleNotFound,
    #[error("{message}")]
    InvalidField {
        field: &'static str,
        message: String,
    },
    #[error("several fields are wrong")]
    InvalidFields(Vec<Problem>),
    #[error("{message}")]
    Conflict {
        code: &'static str,
        message: &'static str,
    },
}

/// Subnets and security groups share their error codes, so the message decides.
fn network_field(code: &str, message: &str) -> Option<&'static str> {
    let message = message.to_lowercase();
    match code {
        "SubnetNotFound" | "InvalidSubnet" => Some("subnetIds"),
        "InvalidSecurityGroup" => Some("securityGroupIds"),
        "InvalidConfigurationRequest" | "ValidationError" => {
            if message.contains("security group") {
                Some("securityGroupIds")
            } else {
                message.contains("subnet").then_some("subnetIds")
            }
        }
        _ => None,
    }
}

impl ElbError {
    pub fn field(field: &'static str, message: impl Into<String>) -> Self {
        Self::InvalidField {
            field,
            message: message.into(),
        }
    }

    pub fn conflict(code: &'static str, message: &'static str) -> Self {
        Self::Conflict { code, message }
    }

    /// What AWS calls this failure, if it comes from AWS.
    pub fn code(&self) -> &str {
        match self {
            Self::Aws(f) => f.code.as_deref().unwrap_or(""),
            _ => "",
        }
    }

    /// Turns what AWS says into our own codes, or an error on a form field.
    pub fn explained(self) -> Self {
        let Self::Aws(failure) = &self else {
            return self;
        };
        let code = self.code();
        let message = failure.message.clone();
        if let Some(field) = network_field(code, &message) {
            let missing = code == "SubnetNotFound";
            return Self::field(
                field,
                if missing {
                    "The subnet does not exist".to_owned()
                } else {
                    message
                },
            );
        }
        match code {
            "DuplicateLoadBalancerName" => Self::conflict(
                "LOAD_BALANCER_ALREADY_EXISTS",
                "A load balancer with this name already exists",
            ),
            "DuplicateTargetGroupName" => Self::conflict(
                "TARGET_GROUP_ALREADY_EXISTS",
                "A target group with this name already exists",
            ),
            "DuplicateListener" => Self::conflict(
                "LISTENER_ALREADY_EXISTS",
                "The load balancer already has a listener on this port",
            ),
            "PriorityInUse" => Self::conflict(
                "PRIORITY_IN_USE",
                "Another rule of the listener has this priority",
            ),
            "TooManyRules" => {
                Self::conflict("TOO_MANY_RULES", "A load balancer has at most 100 rules")
            }
            "ResourceInUse" => Self::conflict(
                "TARGET_GROUP_IN_USE",
                "A listener or a rule still forwards to this target group",
            ),
            "IncompatibleProtocols" => Self::field(
                "action",
                "The target group's protocol doesn't fit this listener",
            ),
            "TargetGroupAssociationLimit" => Self::field(
                "action",
                "Another load balancer already uses the target group",
            ),
            "InvalidLoadBalancerAction" => Self::field("action", message),
            "TargetGroupNotFound" => Self::field("action", "The target group does not exist"),
            _ => self,
        }
    }
}

impl From<Problem> for ElbError {
    fn from((field, message): Problem) -> Self {
        Self::InvalidField { field, message }
    }
}

impl From<Vec<Problem>> for ElbError {
    fn from(problems: Vec<Problem>) -> Self {
        Self::InvalidFields(problems)
    }
}

impl From<ElbError> for AppError {
    fn from(err: ElbError) -> Self {
        match err {
            ElbError::Aws(f) => f.into(),
            ElbError::Emulator(e) => e.into(),
            ElbError::LoadBalancerNotFound => AppError::not_found(
                "LOAD_BALANCER_NOT_FOUND",
                "The load balancer does not exist",
            ),
            ElbError::TargetGroupNotFound => {
                AppError::not_found("TARGET_GROUP_NOT_FOUND", "The target group does not exist")
            }
            ElbError::ListenerNotFound => {
                AppError::not_found("LISTENER_NOT_FOUND", "The listener does not exist")
            }
            ElbError::RuleNotFound => {
                AppError::not_found("RULE_NOT_FOUND", "The rule does not exist")
            }
            ElbError::InvalidField { field, message } => AppError::field(field, message),
            ElbError::InvalidFields(problems) => {
                let first = problems.first().map(|(_, m)| m.clone());
                let fields: Map<String, Value> = problems
                    .into_iter()
                    .map(|(field, message)| (field.to_owned(), json!([message])))
                    .collect();
                AppError::validation(first.unwrap_or_default())
                    .with_details(json!({ "fields": fields }))
            }
            ElbError::Conflict { code, message } => AppError::conflict(code, message),
        }
    }
}
