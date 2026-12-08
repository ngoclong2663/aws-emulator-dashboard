use serde_json::json;
use shared::error::AppError;

use super::{R, StepFunctionsUseCases};
use crate::{
    domain::{LoggingInput, MachineInput, rules::account_of_role},
    error::{StatesError, states},
};

impl StepFunctionsUseCases {
    /// The logging a state machine gets: off without a log group.
    fn logging_of(&self, b: &MachineInput, account: &str) -> LoggingInput {
        match b.log_group.as_deref() {
            Some(group) if b.log_level != "OFF" && !group.is_empty() => LoggingInput {
                level: b.log_level.clone(),
                include_execution_data: b.include_execution_data,
                log_group_arn: Some(format!(
                    "arn:aws:logs:{}:{account}:log-group:{group}:*",
                    self.region
                )),
            },
            _ => LoggingInput {
                level: "OFF".into(),
                include_execution_data: false,
                log_group_arn: None,
            },
        }
    }

    /// Checks the definition with Step Functions' validator, then creates or updates the state
    /// machine. Its ARN.
    #[tracing::instrument(skip(self, b), fields(name = %b.name))]
    pub async fn put_machine(&self, b: &MachineInput) -> R<String> {
        let (result, diagnostics) = self
            .store
            .validate(&b.definition, &b.kind)
            .await
            .map_err(states)?;
        if result == "FAIL" {
            let message = diagnostics
                .first()
                .map(|d| d.message.clone())
                .filter(|m| !m.is_empty())
                .unwrap_or_else(|| "The definition isn't valid".into());
            return Err(StatesError::Refused(
                AppError::bad_request("INVALID_DEFINITION", message)
                    .with_details(json!({ "diagnostics": diagnostics })),
            ));
        }
        let logging = self.logging_of(b, &account_of_role(&b.role_arn));
        if let Some(arn) = &b.arn {
            self.store
                .update(arn, &b.definition, &b.role_arn, &logging)
                .await
                .map_err(states)?;
            return Ok(arn.clone());
        }
        let arn = self
            .store
            .create(&b.name, &b.kind, &b.definition, &b.role_arn, &logging)
            .await
            .map_err(states)?;
        Ok(arn.unwrap_or_default())
    }
}
