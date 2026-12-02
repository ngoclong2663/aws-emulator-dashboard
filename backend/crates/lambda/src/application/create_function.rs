use super::LambdaUseCases;
use crate::{
    domain::{Code, FunctionSummary, NewFunction, rules},
    error::LambdaError,
};

impl LambdaUseCases {
    /// Checks what the emulator accepts and AWS refuses: a role that doesn't exist, environment
    /// names, and a zip without its handler (found only at the first call).
    #[tracing::instrument(skip(self, function, code), fields(name = %function.name))]
    pub async fn create_function(
        &self,
        function: NewFunction,
        code: Code,
    ) -> Result<FunctionSummary, LambdaError> {
        if !rules::RUNTIMES.contains(&function.runtime.as_str()) {
            return Err(LambdaError::RuntimeNotSupported(
                "The emulator runs only Node.js and Python functions".into(),
            ));
        }
        let role_name = function.role.rsplit('/').next().unwrap_or_default();
        match self.store.role_trust(role_name).await? {
            None => {
                return Err(LambdaError::RoleNotUsable(format!(
                    "The role {role_name} doesn't exist"
                )));
            }
            Some(trust) if !rules::trusts_lambda(&trust) => {
                return Err(LambdaError::RoleNotUsable(format!(
                    "The role {role_name} doesn't let Lambda use it: its trust policy must allow lambda.amazonaws.com"
                )));
            }
            Some(_) => {}
        }
        self.check_code(&code, &function.runtime, &function.handler)
            .await?;
        self.store.create(&function, code).await
    }
}
