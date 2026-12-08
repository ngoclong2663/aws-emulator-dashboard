use super::{ApiGatewayUseCases, R};
use crate::{
    domain::{AuthorizerFields, AuthorizerInput, AuthorizerTarget},
    error::{API_MISSING, AUTHORIZER_MISSING, gateway},
};

impl ApiGatewayUseCases {
    /// Creates or changes an authorizer: JWT, or a Lambda function (REQUEST, payload 2.0). The
    /// authorizer's ID.
    #[tracing::instrument(skip(self, b))]
    pub async fn put_authorizer(&self, b: &AuthorizerInput) -> R<String> {
        let fields = match &b.target {
            AuthorizerTarget::Jwt { issuer, audience } => AuthorizerFields::Jwt {
                name: b.name.clone(),
                identity_source: b.identity_source.clone(),
                issuer: issuer.clone(),
                audience: audience.clone(),
            },
            AuthorizerTarget::Lambda {
                function_name,
                simple_responses,
                ttl,
            } => AuthorizerFields::Request {
                name: b.name.clone(),
                identity_source: b.identity_source.clone(),
                uri: format!(
                    "arn:aws:apigateway:{}:lambda:path/2015-03-31/functions/{}/invocations",
                    self.region,
                    self.function_arn(function_name).await?
                ),
                simple_responses: *simple_responses,
                ttl: *ttl,
            },
        };
        let Some(id) = &b.id else {
            return self
                .store
                .create_authorizer(&b.api_id, &fields)
                .await
                .map_err(gateway(API_MISSING));
        };
        self.store
            .update_authorizer(&b.api_id, id, &fields)
            .await
            .map_err(gateway(AUTHORIZER_MISSING))?;
        Ok(id.clone())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_authorizer(&self, api_id: &str, id: &str) -> R<()> {
        self.store
            .delete_authorizer(api_id, id)
            .await
            .map_err(gateway(AUTHORIZER_MISSING))
    }
}
