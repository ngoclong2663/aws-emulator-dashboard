//! `writes.ts`: the console's writes. An update sends every setting it read first.

use shared::error::AppError;

use super::{CognitoUseCases, R};
use crate::{
    domain::{
        ClientInput, GroupInput, IdentityPoolInput, ResourceServerInput, UserActionInput,
        UserInput, UserPoolInput, rules::statement_id,
    },
    error::{CognitoError, Missing, cognito, message_of, pool_err},
};

impl CognitoUseCases {
    pub async fn put_user_pool(&self, b: &UserPoolInput) -> R<String> {
        match &b.id {
            None => self.pools.create_pool(b).await.map_err(pool_err),
            Some(id) => {
                self.pools.update_pool(id, b).await.map_err(pool_err)?;
                Ok(id.clone())
            }
        }
    }

    pub async fn delete_user_pool(&self, id: &str) -> R<()> {
        self.pools.delete_pool(id).await.map_err(pool_err)
    }

    pub async fn put_client(&self, b: &ClientInput) -> R<String> {
        match &b.id {
            None => self.pools.create_client(b).await.map_err(pool_err),
            Some(id) => {
                self.pools
                    .update_client(id, b)
                    .await
                    .map_err(|e| cognito(e, Missing::Client))?;
                Ok(id.clone())
            }
        }
    }

    pub async fn delete_client(&self, pool: &str, id: &str) -> R<()> {
        self.pools
            .delete_client(pool, id)
            .await
            .map_err(|e| cognito(e, Missing::Client))
    }

    /// A user with a temporary password (changed at the first sign-in) or a permanent one.
    pub async fn put_user(&self, b: &UserInput) -> R<String> {
        self.pools.create_user(b).await.map_err(pool_err)?;
        if b.permanent {
            let set = crate::domain::UserActionInput {
                pool_id: b.pool_id.clone(),
                username: b.username.clone(),
                action: crate::domain::UserAction::SetPassword {
                    password: b.password.clone(),
                    permanent: true,
                },
            };
            if let Err(err) = self.pools.user_action(&set).await {
                // Don't leave a user without the password asked for.
                let _ = self.pools.delete_user(&b.pool_id, &b.username).await;
                return Err(pool_err(err));
            }
        }
        Ok(b.username.clone())
    }

    pub async fn delete_user(&self, pool: &str, username: &str) -> R<()> {
        self.pools
            .delete_user(pool, username)
            .await
            .map_err(pool_err)
    }

    pub async fn user_action(&self, b: &UserActionInput) -> R<()> {
        self.pools.user_action(b).await.map_err(pool_err)
    }

    pub async fn put_group(&self, b: &GroupInput) -> R<String> {
        let exists = match self.pools.get_group(&b.pool_id, &b.name).await {
            Ok(()) => true,
            Err(e)
                if e.code() == "ResourceNotFoundException" && e.message().starts_with("Group") =>
            {
                false
            }
            Err(e) => return Err(pool_err(e)),
        };
        self.pools
            .put_group(exists, b)
            .await
            .map_err(|e| cognito(e, Missing::Group))?;
        Ok(b.name.clone())
    }

    pub async fn delete_group(&self, pool: &str, name: &str) -> R<()> {
        self.pools
            .delete_group(pool, name)
            .await
            .map_err(|e| cognito(e, Missing::Group))
    }

    pub async fn put_domain(&self, pool: &str, domain: &str) -> R<(String, String)> {
        self.pools
            .create_domain(pool, domain)
            .await
            .map_err(pool_err)?;
        Ok((
            domain.to_owned(),
            format!("{}/{domain}/oauth2/token", self.endpoint),
        ))
    }

    pub async fn delete_domain(&self, pool: &str, domain: &str) -> R<()> {
        self.pools
            .delete_domain(pool, domain)
            .await
            .map_err(pool_err)
    }

    pub async fn put_resource_server(&self, b: &ResourceServerInput) -> R<String> {
        let exists = match self
            .pools
            .get_resource_server(&b.pool_id, &b.identifier)
            .await
        {
            Ok(()) => true,
            Err(e)
                if e.code() == "ResourceNotFoundException"
                    && !e.message().starts_with("User pool ") =>
            {
                false
            }
            Err(e) => return Err(pool_err(e)),
        };
        self.pools
            .put_resource_server(exists, b)
            .await
            .map_err(pool_err)?;
        Ok(b.identifier.clone())
    }

    pub async fn delete_resource_server(&self, pool: &str, identifier: &str) -> R<()> {
        self.pools
            .delete_resource_server(pool, identifier)
            .await
            .map_err(pool_err)
    }

    pub async fn put_identity_pool(&self, b: &IdentityPoolInput) -> R<String> {
        let missing = |e| cognito(e, Missing::IdentityPool);
        let id = match &b.id {
            None => self.identity.create_pool(b).await.map_err(missing)?,
            Some(id) => {
                self.identity.update_pool(id, b).await.map_err(missing)?;
                id.clone()
            }
        };
        self.identity
            .set_roles(
                &id,
                b.authenticated_role_arn
                    .as_deref()
                    .filter(|a| !a.is_empty()),
                b.unauthenticated_role_arn
                    .as_deref()
                    .filter(|a| !a.is_empty()),
            )
            .await
            .map_err(missing)?;
        Ok(id)
    }

    pub async fn delete_identity_pool(&self, id: &str) -> R<()> {
        self.identity
            .delete_pool(id)
            .await
            .map_err(|e| cognito(e, Missing::IdentityPool))
    }

    /// Lets Cognito call a trigger function for this pool: a resource policy statement for
    /// cognito-idp.amazonaws.com. Already there: nothing to do.
    pub async fn allow_trigger(&self, pool: &str, function: &str) -> R<(String, String)> {
        let p = self.pools.pool(pool).await.map_err(pool_err)?;
        let source = p.arn.unwrap_or_default();
        let sid = statement_id(pool);
        match self.functions.allow_cognito(function, &sid, &source).await {
            Ok(()) => Ok((sid, source)),
            Err(e) if e.code() == "ResourceConflictException" => Ok((sid, source)),
            Err(e) if e.code() == "ResourceNotFoundException" => Err(CognitoError::Refused(
                AppError::not_found("FUNCTION_NOT_FOUND", "The function does not exist"),
            )),
            Err(e) => {
                let message = match &e {
                    CognitoError::Aws(f) => message_of(&f.message),
                    other => other.message(),
                };
                let message = if message.is_empty() {
                    "Lambda refused the permission".to_owned()
                } else {
                    message
                };
                Err(CognitoError::Refused(AppError::bad_request(
                    "AWS_VALIDATION_ERROR",
                    message,
                )))
            }
        }
    }
}
