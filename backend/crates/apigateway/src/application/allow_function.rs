use lambda::error::LambdaError;

use super::{ApiGatewayUseCases, R, http_integrations::lambda_call};
use crate::{
    domain::{
        PermissionInput,
        rules::{account_of, execute_arn},
    },
    error::ApiGatewayError,
};

impl ApiGatewayUseCases {
    /// Lets API Gateway call the function for every route and stage of the API, with one
    /// statement per API. The statement's ID and the source ARN.
    #[tracing::instrument(skip(self, b))]
    pub async fn allow_function(&self, b: &PermissionInput) -> R<(String, String)> {
        let arn = self.function_arn(&b.function_name).await?;
        let source_arn = execute_arn(&self.region, &account_of(&arn), &b.id, "*");
        let statement_id = format!("apigateway-{}", b.id);
        let add = || async {
            self.functions
                .add_permission(&b.function_name, &statement_id, &source_arn)
                .await
                .map_err(lambda_call)
        };
        match add().await {
            Ok(()) => {}
            Err(ApiGatewayError::Lambda(
                LambdaError::FunctionExists | LambdaError::NotReady(_),
            )) => {
                // A statement with this ID exists: replace it.
                self.functions
                    .remove_permission(&b.function_name, &statement_id)
                    .await
                    .map_err(lambda_call)?;
                add().await?;
            }
            Err(e) => return Err(e),
        }
        Ok((statement_id, source_arn))
    }
}
