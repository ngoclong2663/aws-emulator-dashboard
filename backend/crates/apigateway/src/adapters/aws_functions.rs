use async_trait::async_trait;
use shared::aws::{AwsClients, Clients, aws_failure};

use crate::ports::out::{FunctionStore, R};

/// [`FunctionStore`] backed by the Lambda and CloudWatch Logs SDKs.
pub struct AwsFunctionStore {
    aws: AwsClients,
}

impl AwsFunctionStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn clients(&self) -> R<Clients> {
        Ok(self.aws.get().await?)
    }
}

#[async_trait]
impl FunctionStore for AwsFunctionStore {
    async fn function_arn(&self, name: &str) -> R<String> {
        let c = self.clients().await?;
        let out = c
            .lambda
            .get_function_configuration()
            .function_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.function_arn().unwrap_or_default().to_owned())
    }

    async fn policy(&self, name: &str) -> R<Option<String>> {
        let c = self.clients().await?;
        let out = c
            .lambda
            .get_policy()
            .function_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.policy().map(str::to_owned))
    }

    async fn add_permission(&self, name: &str, statement_id: &str, source_arn: &str) -> R<()> {
        let c = self.clients().await?;
        c.lambda
            .add_permission()
            .function_name(name)
            .statement_id(statement_id)
            .action("lambda:InvokeFunction")
            .principal("apigateway.amazonaws.com")
            .source_arn(source_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn remove_permission(&self, name: &str, statement_id: &str) -> R<()> {
        let c = self.clients().await?;
        c.lambda
            .remove_permission()
            .function_name(name)
            .statement_id(statement_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn log_messages(&self, group: &str, start_ms: i64) -> R<Vec<String>> {
        let c = self.clients().await?;
        let out = c
            .logs
            .filter_log_events()
            .log_group_name(group)
            .start_time(start_ms)
            .limit(100)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .events()
            .iter()
            .map(|e| e.message().unwrap_or_default().to_owned())
            .collect())
    }
}
