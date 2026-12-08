use lambda::error::LambdaError;

use super::{ApiGatewayUseCases, R};
use crate::{
    domain::{IntegrationFields, IntegrationInput, IntegrationTarget},
    error::{API_MISSING, ApiGatewayError, INTEGRATION_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// A function's ARN; FUNCTION_NOT_FOUND and the other Lambda refusals as the Lambda pages
    /// answer them (`lambdaCall`).
    pub(super) async fn function_arn(&self, name: &str) -> R<String> {
        self.functions.function_arn(name).await.map_err(lambda_call)
    }

    /// Creates or changes an integration: a Lambda proxy or an HTTP proxy. The integration's ID.
    #[tracing::instrument(skip(self, b))]
    pub async fn put_integration(&self, b: &IntegrationInput) -> R<String> {
        let fields = match &b.target {
            IntegrationTarget::Lambda {
                function_name,
                payload_version,
            } => IntegrationFields {
                kind: "AWS_PROXY".into(),
                uri: self.function_arn(function_name).await?,
                method: None,
                payload_version: payload_version.clone(),
                timeout_ms: b.timeout_ms,
            },
            IntegrationTarget::Http { url, method } => IntegrationFields {
                kind: "HTTP_PROXY".into(),
                uri: url.clone(),
                method: Some(method.clone()),
                payload_version: "1.0".into(),
                timeout_ms: b.timeout_ms,
            },
        };
        let Some(id) = &b.id else {
            return self
                .store
                .create_integration(&b.api_id, &fields)
                .await
                .map_err(gateway(API_MISSING));
        };
        self.store
            .update_integration(&b.api_id, id, &fields)
            .await
            .map_err(gateway(INTEGRATION_MISSING))?;
        Ok(id.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_integration(&self, api_id: &str, id: &str) -> R<()> {
        self.store
            .delete_integration(api_id, id)
            .await
            .map_err(gateway(INTEGRATION_MISSING))
    }
}

/// Maps a Lambda call's refusal as `lambdaCall` does.
pub(super) fn lambda_call(err: ApiGatewayError) -> ApiGatewayError {
    match err {
        ApiGatewayError::Aws(f) => LambdaError::from(f).into(),
        other => other,
    }
}
