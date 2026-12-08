//! The ports on the AWS SDK pointed at the emulator.

use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use aws_sdk_cognitoidentity::types::CognitoIdentityProvider;
use aws_sdk_cognitoidentityprovider::types::{
    AdminCreateUserConfigType, AttributeType, AuthFlowType, ChallengeNameType,
    DeletionProtectionType, ExplicitAuthFlowsType, LambdaConfigType, MessageActionType,
    OAuthFlowType, PasswordPolicyType, ResourceServerScopeType, TimeUnitsType,
    TokenValidityUnitsType, UserPoolPolicyType, UsernameAttributeType, VerifiedAttributeType,
};
use aws_smithy_types::{DateTime, timeout::TimeoutConfig};
use serde_json::Value;
use shared::aws::{AwsClients, AwsFailure, Clients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        ClientInput, ClientRecord, Credentials, GroupInput, IdentityPoolInput, IdentityPoolRecord,
        PoolGroup, PoolRecord, ResourceServer, ResourceServerInput, Scope, Started, Tokens,
        UserAction, UserActionInput, UserInput, UserPoolInput, UserPoolSummary, UserRecord,
        rules::{self, TRIGGER_NAMES},
    },
    error::CognitoError,
    ports::out::{FunctionStore, IdentityStore, KeyFetcher, R, RoleStore, UserPoolStore},
};

fn iso(d: Option<&DateTime>) -> Option<String> {
    d.map(|d| iso_from_nanos(d.as_nanos()))
}

fn owned(v: Option<&str>) -> Option<String> {
    v.map(str::to_owned)
}

fn pairs(map: Option<&HashMap<String, String>>) -> Vec<(String, String)> {
    map.map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default()
}

/// Every string field of a pool's Lambda config, by the name the console knows it by.
fn lambda_pairs(c: &LambdaConfigType) -> Vec<(String, String)> {
    let fields = [
        ("PreSignUp", c.pre_sign_up()),
        ("CustomMessage", c.custom_message()),
        ("PostConfirmation", c.post_confirmation()),
        ("PreAuthentication", c.pre_authentication()),
        ("PostAuthentication", c.post_authentication()),
        ("DefineAuthChallenge", c.define_auth_challenge()),
        ("CreateAuthChallenge", c.create_auth_challenge()),
        (
            "VerifyAuthChallengeResponse",
            c.verify_auth_challenge_response(),
        ),
        ("PreTokenGeneration", c.pre_token_generation()),
        ("UserMigration", c.user_migration()),
    ];
    fields
        .into_iter()
        .filter_map(|(n, v)| v.map(|v| (n.to_owned(), v.to_owned())))
        .collect()
}

fn set_trigger(c: &mut LambdaConfigType, name: &str, arn: Option<String>) {
    match name {
        "PreSignUp" => c.pre_sign_up = arn,
        "CustomMessage" => c.custom_message = arn,
        "PostConfirmation" => c.post_confirmation = arn,
        "PreAuthentication" => c.pre_authentication = arn,
        "PreTokenGeneration" => c.pre_token_generation = arn,
        "PostAuthentication" => c.post_authentication = arn,
        "UserMigration" => c.user_migration = arn,
        _ => {}
    }
}

/// The pool's Lambda config with the console's triggers replaced, and every other setting kept.
fn lambda_config_of(
    existing: Option<&LambdaConfigType>,
    triggers: &[crate::domain::TriggerInput],
) -> LambdaConfigType {
    let mut out = existing
        .cloned()
        .unwrap_or_else(|| LambdaConfigType::builder().build());
    for name in TRIGGER_NAMES {
        set_trigger(&mut out, name, None);
    }
    if triggers.iter().any(|t| t.name == "PreTokenGeneration")
        || existing.is_some_and(|e| e.pre_token_generation_config().is_some())
    {
        out.pre_token_generation_config = None;
    }
    for t in triggers {
        set_trigger(&mut out, &t.name, Some(t.function_arn.clone()));
    }
    out
}

fn password_policy(b: &UserPoolInput, existing: Option<&PasswordPolicyType>) -> PasswordPolicyType {
    let mut p = existing
        .cloned()
        .unwrap_or_else(|| PasswordPolicyType::builder().build());
    p.minimum_length = Some(b.min_length as i32);
    p.require_uppercase = b.require_uppercase;
    p.require_lowercase = b.require_lowercase;
    p.require_numbers = b.require_numbers;
    p.require_symbols = b.require_symbols;
    p.temporary_password_validity_days = b.temporary_days as i32;
    p
}

fn protection(on: bool) -> DeletionProtectionType {
    if on {
        DeletionProtectionType::Active
    } else {
        DeletionProtectionType::Inactive
    }
}

fn started(
    challenge: Option<&ChallengeNameType>,
    session: Option<&str>,
    tokens: Option<&aws_sdk_cognitoidentityprovider::types::AuthenticationResultType>,
) -> Started {
    Started {
        challenge: challenge.map(|c| c.as_str().to_owned()),
        session: owned(session),
        tokens: tokens.map(|t| Tokens {
            id_token: owned(t.id_token()),
            access_token: owned(t.access_token()),
            refresh_token: owned(t.refresh_token()),
            expires_in: Some(i64::from(t.expires_in())),
        }),
    }
}

fn map_of(params: Vec<(String, String)>) -> HashMap<String, String> {
    params.into_iter().collect()
}

/// The settings a create and an update of an app client both send.
macro_rules! client_settings {
    ($call:expr, $b:expr) => {{
        let b = $b;
        let oauth = !b.oauth_flows.is_empty();
        $call
            .client_name(&b.name)
            .set_explicit_auth_flows(Some(
                b.flows
                    .iter()
                    .map(|f| ExplicitAuthFlowsType::from(f.as_str()))
                    .collect(),
            ))
            .set_allowed_o_auth_flows(oauth.then(|| {
                b.oauth_flows
                    .iter()
                    .map(|f| OAuthFlowType::from(f.as_str()))
                    .collect()
            }))
            .set_allowed_o_auth_scopes(oauth.then(|| b.scopes.clone()))
            .allowed_o_auth_flows_user_pool_client(oauth)
            .set_callback_urls((!b.callback_urls.is_empty()).then(|| b.callback_urls.clone()))
            .access_token_validity(b.access_minutes as i32)
            .id_token_validity(b.id_minutes as i32)
            .refresh_token_validity(b.refresh_days as i32)
            .token_validity_units(
                TokenValidityUnitsType::builder()
                    .access_token(TimeUnitsType::Minutes)
                    .id_token(TimeUnitsType::Minutes)
                    .refresh_token(TimeUnitsType::Days)
                    .build(),
            )
    }};
}

/// SupportedIdentityProviders: COGNITO for the code and implicit flows.
fn identity_providers(b: &ClientInput) -> Option<Vec<String>> {
    b.oauth_flows
        .iter()
        .any(|f| f != "client_credentials")
        .then(|| vec!["COGNITO".to_owned()])
}

// ---------------------------------------------------------------- user pools

pub struct AwsUserPoolStore {
    aws: AwsClients,
}

impl AwsUserPoolStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn c(&self) -> R<Clients> {
        Ok(self.aws.get().await?)
    }
}

#[async_trait]
impl UserPoolStore for AwsUserPoolStore {
    async fn pools(&self) -> R<Vec<UserPoolSummary>> {
        let c = self.c().await?;
        let mut pools = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let out = c
                .cognito
                .list_user_pools()
                .max_results(60)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            pools.extend(out.user_pools().iter().map(|p| UserPoolSummary {
                id: p.id().unwrap_or_default().to_owned(),
                name: p.name().unwrap_or_default().to_owned(),
                created: iso(p.creation_date()),
                modified: iso(p.last_modified_date()),
            }));
            token = out
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() || pools.len() >= 600 {
                return Ok(pools);
            }
        }
    }

    async fn pool(&self, id: &str) -> R<PoolRecord> {
        let c = self.c().await?;
        let out = c
            .cognito
            .describe_user_pool()
            .user_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let Some(p) = out.user_pool() else {
            return Ok(PoolRecord::default());
        };
        let pp = p.policies().and_then(|x| x.password_policy());
        Ok(PoolRecord {
            id: owned(p.id()),
            name: owned(p.name()),
            arn: owned(p.arn()),
            created: iso(p.creation_date()),
            modified: iso(p.last_modified_date()),
            username_attributes: p
                .username_attributes()
                .iter()
                .map(|a| a.as_str().to_owned())
                .collect(),
            auto_verified: p
                .auto_verified_attributes()
                .iter()
                .map(|a| a.as_str().to_owned())
                .collect(),
            admin_create_only: p
                .admin_create_user_config()
                .map(|a| a.allow_admin_create_user_only()),
            mfa: p.mfa_configuration().map(|m| m.as_str().to_owned()),
            deletion_protection: p.deletion_protection().map(|d| d.as_str().to_owned()),
            estimated_users: Some(i64::from(p.estimated_number_of_users())),
            min_length: pp.and_then(|x| x.minimum_length()).map(i64::from),
            require_uppercase: pp.map(|x| x.require_uppercase()),
            require_lowercase: pp.map(|x| x.require_lowercase()),
            require_numbers: pp.map(|x| x.require_numbers()),
            require_symbols: pp.map(|x| x.require_symbols()),
            temporary_days: pp.map(|x| i64::from(x.temporary_password_validity_days())),
            schema: p
                .schema_attributes()
                .iter()
                .map(|a| {
                    (
                        owned(a.name()),
                        a.attribute_data_type().map(|t| t.as_str().to_owned()),
                        a.mutable(),
                    )
                })
                .collect(),
            lambda: p.lambda_config().map(lambda_pairs).unwrap_or_default(),
            pre_token_arn: p
                .lambda_config()
                .and_then(|l| l.pre_token_generation_config())
                .map(|x| x.lambda_arn().to_owned()),
            domain: owned(p.domain()),
            tags: pairs(p.user_pool_tags()),
        })
    }

    async fn client_ids(&self, pool: &str) -> R<Vec<String>> {
        let c = self.c().await?;
        let out = c
            .cognito
            .list_user_pool_clients()
            .user_pool_id(pool)
            .max_results(60)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .user_pool_clients()
            .iter()
            .map(|x| x.client_id().unwrap_or_default().to_owned())
            .collect())
    }

    async fn client(&self, pool: &str, id: &str) -> R<ClientRecord> {
        let c = self.c().await?;
        let out = c
            .cognito
            .describe_user_pool_client()
            .user_pool_id(pool)
            .client_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let Some(x) = out.user_pool_client() else {
            return Ok(ClientRecord::default());
        };
        let units = x.token_validity_units();
        let unit = |u: Option<&TimeUnitsType>| u.map(|u| u.as_str().to_owned());
        Ok(ClientRecord {
            id: owned(x.client_id()),
            name: owned(x.client_name()),
            secret: owned(x.client_secret()),
            flows: x
                .explicit_auth_flows()
                .iter()
                .map(|f| f.as_str().to_owned())
                .collect(),
            oauth_flows: x
                .allowed_o_auth_flows()
                .iter()
                .map(|f| f.as_str().to_owned())
                .collect(),
            scopes: x.allowed_o_auth_scopes().to_vec(),
            callback_urls: x.callback_urls().to_vec(),
            access_validity: x.access_token_validity().map(i64::from),
            id_validity: x.id_token_validity().map(i64::from),
            refresh_validity: Some(i64::from(x.refresh_token_validity())),
            access_unit: unit(units.and_then(|u| u.access_token())),
            id_unit: unit(units.and_then(|u| u.id_token())),
            refresh_unit: unit(units.and_then(|u| u.refresh_token())),
        })
    }

    async fn groups(&self, pool: &str) -> R<Vec<PoolGroup>> {
        let c = self.c().await?;
        let out = c
            .cognito
            .list_groups()
            .user_pool_id(pool)
            .limit(60)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .groups()
            .iter()
            .map(|g| PoolGroup {
                name: g.group_name().unwrap_or_default().to_owned(),
                description: g.description().unwrap_or_default().to_owned(),
                precedence: g.precedence().map(i64::from),
                role_arn: owned(g.role_arn()),
                created: iso(g.creation_date()),
            })
            .collect())
    }

    async fn resource_servers(&self, pool: &str) -> R<Vec<ResourceServer>> {
        let c = self.c().await?;
        let out = c
            .cognito
            .list_resource_servers()
            .user_pool_id(pool)
            .max_results(50)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .resource_servers()
            .iter()
            .map(|s| ResourceServer {
                identifier: s.identifier().unwrap_or_default().to_owned(),
                name: s.name().unwrap_or_default().to_owned(),
                scopes: s
                    .scopes()
                    .iter()
                    .map(|x| Scope {
                        name: x.scope_name().to_owned(),
                        description: x.scope_description().to_owned(),
                    })
                    .collect(),
            })
            .collect())
    }

    async fn users(&self, pool: &str, filter: Option<&str>) -> R<Vec<UserRecord>> {
        let c = self.c().await?;
        let out = c
            .cognito
            .list_users()
            .user_pool_id(pool)
            .limit(60)
            .set_filter(filter.map(str::to_owned))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .users()
            .iter()
            .map(|u| UserRecord {
                username: owned(u.username()),
                attributes: u
                    .attributes()
                    .iter()
                    .map(|a| (Some(a.name().to_owned()), owned(a.value())))
                    .collect(),
                status: u.user_status().map(|s| s.as_str().to_owned()),
                enabled: Some(u.enabled()),
                created: iso(u.user_create_date()),
                modified: iso(u.user_last_modified_date()),
            })
            .collect())
    }

    async fn user_groups(&self, pool: &str, username: &str) -> R<Vec<String>> {
        let c = self.c().await?;
        let out = c
            .cognito
            .admin_list_groups_for_user()
            .user_pool_id(pool)
            .username(username)
            .limit(60)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .groups()
            .iter()
            .map(|g| g.group_name().unwrap_or_default().to_owned())
            .collect())
    }

    async fn initiate(
        &self,
        admin: bool,
        pool: &str,
        client: &str,
        params: Vec<(String, String)>,
    ) -> R<Started> {
        let c = self.c().await?;
        if admin {
            let out = c
                .cognito
                .admin_initiate_auth()
                .user_pool_id(pool)
                .client_id(client)
                .auth_flow(AuthFlowType::AdminUserPasswordAuth)
                .set_auth_parameters(Some(map_of(params)))
                .send()
                .await
                .map_err(aws_failure)?;
            return Ok(started(
                out.challenge_name(),
                out.session(),
                out.authentication_result(),
            ));
        }
        let out = c
            .cognito
            .initiate_auth()
            .client_id(client)
            .auth_flow(AuthFlowType::UserPasswordAuth)
            .set_auth_parameters(Some(map_of(params)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(started(
            out.challenge_name(),
            out.session(),
            out.authentication_result(),
        ))
    }

    async fn respond(
        &self,
        admin: bool,
        pool: &str,
        client: &str,
        session: Option<String>,
        responses: Vec<(String, String)>,
    ) -> R<Started> {
        let c = self.c().await?;
        if admin {
            let out = c
                .cognito
                .admin_respond_to_auth_challenge()
                .user_pool_id(pool)
                .client_id(client)
                .challenge_name(ChallengeNameType::NewPasswordRequired)
                .set_session(session)
                .set_challenge_responses(Some(map_of(responses)))
                .send()
                .await
                .map_err(aws_failure)?;
            return Ok(started(
                out.challenge_name(),
                out.session(),
                out.authentication_result(),
            ));
        }
        let out = c
            .cognito
            .respond_to_auth_challenge()
            .client_id(client)
            .challenge_name(ChallengeNameType::NewPasswordRequired)
            .set_session(session)
            .set_challenge_responses(Some(map_of(responses)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(started(
            out.challenge_name(),
            out.session(),
            out.authentication_result(),
        ))
    }

    async fn create_pool(&self, b: &UserPoolInput) -> R<String> {
        let c = self.c().await?;
        let names = &b.username_attributes;
        let out = c
            .cognito
            .create_user_pool()
            .pool_name(&b.name)
            .set_username_attributes((!names.is_empty()).then(|| {
                names
                    .iter()
                    .map(|n| UsernameAttributeType::from(n.as_str()))
                    .collect()
            }))
            .set_auto_verified_attributes(
                names
                    .iter()
                    .any(|n| n == "email")
                    .then(|| vec![VerifiedAttributeType::Email]),
            )
            .policies(
                UserPoolPolicyType::builder()
                    .password_policy(password_policy(b, None))
                    .build(),
            )
            .set_lambda_config(
                (!b.triggers.is_empty()).then(|| lambda_config_of(None, &b.triggers)),
            )
            .admin_create_user_config(
                AdminCreateUserConfigType::builder()
                    .allow_admin_create_user_only(b.admin_create_only)
                    .build(),
            )
            .deletion_protection(protection(b.deletion_protection))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .user_pool()
            .and_then(|p| p.id())
            .unwrap_or_default()
            .to_owned())
    }

    async fn update_pool(&self, id: &str, b: &UserPoolInput) -> R<()> {
        let c = self.c().await?;
        let out = c
            .cognito
            .describe_user_pool()
            .user_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let Some(p) = out.user_pool() else {
            return Err(CognitoError::Refused(shared::error::AppError::not_found(
                "POOL_NOT_FOUND",
                "The user pool does not exist",
            )));
        };
        let mut policies = p
            .policies()
            .cloned()
            .unwrap_or_else(|| UserPoolPolicyType::builder().build());
        policies.password_policy = Some(password_policy(
            b,
            p.policies().and_then(|x| x.password_policy()),
        ));
        let mut admin = p
            .admin_create_user_config()
            .cloned()
            .unwrap_or_else(|| AdminCreateUserConfigType::builder().build());
        admin.allow_admin_create_user_only = b.admin_create_only;
        c.cognito
            .update_user_pool()
            .user_pool_id(id)
            .pool_name(&b.name)
            .policies(policies)
            .lambda_config(lambda_config_of(p.lambda_config(), &b.triggers))
            .set_auto_verified_attributes(p.auto_verified_attributes.clone())
            .set_sms_verification_message(p.sms_verification_message.clone())
            .set_email_verification_message(p.email_verification_message.clone())
            .set_email_verification_subject(p.email_verification_subject.clone())
            .set_verification_message_template(p.verification_message_template.clone())
            .set_sms_authentication_message(p.sms_authentication_message.clone())
            .set_user_attribute_update_settings(p.user_attribute_update_settings.clone())
            .set_mfa_configuration(p.mfa_configuration.clone())
            .set_device_configuration(p.device_configuration.clone())
            .set_email_configuration(p.email_configuration.clone())
            .set_sms_configuration(p.sms_configuration.clone())
            .set_user_pool_tags(p.user_pool_tags.clone())
            .admin_create_user_config(admin)
            .set_user_pool_add_ons(p.user_pool_add_ons.clone())
            .set_account_recovery_setting(p.account_recovery_setting.clone())
            .deletion_protection(protection(b.deletion_protection))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_pool(&self, id: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .delete_user_pool()
            .user_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_client(&self, b: &ClientInput) -> R<String> {
        let c = self.c().await?;
        let call = c
            .cognito
            .create_user_pool_client()
            .user_pool_id(&b.pool_id)
            .generate_secret(b.generate_secret);
        let out = client_settings!(call, b)
            .set_supported_identity_providers(identity_providers(b))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .user_pool_client()
            .and_then(|x| x.client_id())
            .unwrap_or_default()
            .to_owned())
    }

    async fn update_client(&self, id: &str, b: &ClientInput) -> R<()> {
        let c = self.c().await?;
        let out = c
            .cognito
            .describe_user_pool_client()
            .user_pool_id(&b.pool_id)
            .client_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let x = out.user_pool_client();
        let redirect = x
            .and_then(|x| x.default_redirect_uri())
            .filter(|u| b.callback_urls.iter().any(|c| c == u))
            .map(str::to_owned);
        let call = c
            .cognito
            .update_user_pool_client()
            .user_pool_id(&b.pool_id)
            .client_id(id);
        client_settings!(call, b)
            .set_read_attributes(x.and_then(|x| x.read_attributes.clone()))
            .set_write_attributes(x.and_then(|x| x.write_attributes.clone()))
            .set_logout_urls(x.and_then(|x| x.logout_urls.clone()))
            .set_default_redirect_uri(redirect)
            .set_supported_identity_providers(
                identity_providers(b)
                    .or_else(|| x.and_then(|x| x.supported_identity_providers.clone())),
            )
            .set_analytics_configuration(x.and_then(|x| x.analytics_configuration.clone()))
            .set_prevent_user_existence_errors(
                x.and_then(|x| x.prevent_user_existence_errors.clone()),
            )
            .set_enable_token_revocation(x.and_then(|x| x.enable_token_revocation))
            .set_enable_propagate_additional_user_context_data(
                x.and_then(|x| x.enable_propagate_additional_user_context_data),
            )
            .set_auth_session_validity(x.and_then(|x| x.auth_session_validity))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_client(&self, pool: &str, id: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .delete_user_pool_client()
            .user_pool_id(pool)
            .client_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_user(&self, b: &UserInput) -> R<()> {
        let c = self.c().await?;
        let email = if !b.email.is_empty() {
            b.email.clone()
        } else if b.username.contains('@') {
            b.username.clone()
        } else {
            String::new()
        };
        let mut attributes = Vec::new();
        if !email.is_empty() {
            attributes.push(
                AttributeType::builder()
                    .name("email")
                    .value(&email)
                    .build()
                    .map_err(build_failure)?,
            );
            if b.email_verified {
                attributes.push(
                    AttributeType::builder()
                        .name("email_verified")
                        .value("true")
                        .build()
                        .map_err(build_failure)?,
                );
            }
        }
        c.cognito
            .admin_create_user()
            .user_pool_id(&b.pool_id)
            .username(&b.username)
            .set_temporary_password((!b.permanent).then(|| b.password.clone()))
            .message_action(MessageActionType::Suppress)
            .set_user_attributes((!attributes.is_empty()).then_some(attributes))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_user(&self, pool: &str, username: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .admin_delete_user()
            .user_pool_id(pool)
            .username(username)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn user_action(&self, b: &UserActionInput) -> R<()> {
        let c = self.c().await?;
        let (pool, user) = (b.pool_id.as_str(), b.username.as_str());
        let client = &c.cognito;
        match &b.action {
            UserAction::Confirm => client
                .admin_confirm_sign_up()
                .user_pool_id(pool)
                .username(user)
                .send()
                .await
                .map(|_| ())
                .map_err(aws_failure)?,
            UserAction::Enable => client
                .admin_enable_user()
                .user_pool_id(pool)
                .username(user)
                .send()
                .await
                .map(|_| ())
                .map_err(aws_failure)?,
            UserAction::Disable => client
                .admin_disable_user()
                .user_pool_id(pool)
                .username(user)
                .send()
                .await
                .map(|_| ())
                .map_err(aws_failure)?,
            UserAction::SetPassword {
                password,
                permanent,
            } => client
                .admin_set_user_password()
                .user_pool_id(pool)
                .username(user)
                .password(password)
                .permanent(*permanent)
                .send()
                .await
                .map(|_| ())
                .map_err(aws_failure)?,
            UserAction::AddToGroup(group) => client
                .admin_add_user_to_group()
                .user_pool_id(pool)
                .username(user)
                .group_name(group)
                .send()
                .await
                .map(|_| ())
                .map_err(aws_failure)?,
            UserAction::RemoveFromGroup(group) => client
                .admin_remove_user_from_group()
                .user_pool_id(pool)
                .username(user)
                .group_name(group)
                .send()
                .await
                .map(|_| ())
                .map_err(aws_failure)?,
        }
        Ok(())
    }

    async fn get_group(&self, pool: &str, name: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .get_group()
            .user_pool_id(pool)
            .group_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_group(&self, exists: bool, b: &GroupInput) -> R<()> {
        let c = self.c().await?;
        let description = (!b.description.is_empty()).then(|| b.description.clone());
        let precedence = b.precedence.map(|p| p as i32);
        if exists {
            c.cognito
                .update_group()
                .user_pool_id(&b.pool_id)
                .group_name(&b.name)
                .set_description(description)
                .set_precedence(precedence)
                .set_role_arn(b.role_arn.clone())
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            c.cognito
                .create_group()
                .user_pool_id(&b.pool_id)
                .group_name(&b.name)
                .set_description(description)
                .set_precedence(precedence)
                .set_role_arn(b.role_arn.clone())
                .send()
                .await
                .map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn delete_group(&self, pool: &str, name: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .delete_group()
            .user_pool_id(pool)
            .group_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_domain(&self, pool: &str, domain: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .create_user_pool_domain()
            .user_pool_id(pool)
            .domain(domain)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_domain(&self, pool: &str, domain: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .delete_user_pool_domain()
            .user_pool_id(pool)
            .domain(domain)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn get_resource_server(&self, pool: &str, identifier: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .describe_resource_server()
            .user_pool_id(pool)
            .identifier(identifier)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_resource_server(&self, exists: bool, b: &ResourceServerInput) -> R<()> {
        let c = self.c().await?;
        let scopes = b
            .scopes
            .iter()
            .map(|s| {
                ResourceServerScopeType::builder()
                    .scope_name(&s.name)
                    .scope_description(&s.description)
                    .build()
                    .map_err(build_failure)
            })
            .collect::<Result<Vec<_>, _>>()?;
        if exists {
            c.cognito
                .update_resource_server()
                .user_pool_id(&b.pool_id)
                .identifier(&b.identifier)
                .name(&b.name)
                .set_scopes(Some(scopes))
                .send()
                .await
                .map_err(aws_failure)?;
        } else {
            c.cognito
                .create_resource_server()
                .user_pool_id(&b.pool_id)
                .identifier(&b.identifier)
                .name(&b.name)
                .set_scopes(Some(scopes))
                .send()
                .await
                .map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn delete_resource_server(&self, pool: &str, identifier: &str) -> R<()> {
        let c = self.c().await?;
        c.cognito
            .delete_resource_server()
            .user_pool_id(pool)
            .identifier(identifier)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

/// A request the SDK refused to build (a required field left out): a validation failure.
fn build_failure(e: aws_smithy_types::error::operation::BuildError) -> CognitoError {
    CognitoError::Aws(AwsFailure {
        code: Some("ValidationException".to_owned()),
        status: None,
        message: e.to_string(),
        network: false,
    })
}

// ---------------------------------------------------------------- identity pools

pub struct AwsIdentityStore {
    aws: AwsClients,
}

impl AwsIdentityStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn c(&self) -> R<Clients> {
        Ok(self.aws.get().await?)
    }
}

fn providers_of(b: &IdentityPoolInput) -> Vec<CognitoIdentityProvider> {
    b.providers
        .iter()
        .map(|(pool, client)| {
            CognitoIdentityProvider::builder()
                .provider_name(rules::provider_of(pool))
                .client_id(client)
                .server_side_token_check(false)
                .build()
        })
        .collect()
}

fn logins(provider: &str, token: &str) -> HashMap<String, String> {
    HashMap::from([(provider.to_owned(), token.to_owned())])
}

#[async_trait]
impl IdentityStore for AwsIdentityStore {
    async fn pools(&self) -> R<Vec<(String, String)>> {
        let c = self.c().await?;
        let mut pools = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let out = c
                .identity
                .list_identity_pools()
                .max_results(60)
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            pools.extend(out.identity_pools().iter().map(|p| {
                (
                    p.identity_pool_id().unwrap_or_default().to_owned(),
                    p.identity_pool_name().unwrap_or_default().to_owned(),
                )
            }));
            token = out
                .next_token()
                .filter(|t| !t.is_empty())
                .map(str::to_owned);
            if token.is_none() || pools.len() >= 600 {
                return Ok(pools);
            }
        }
    }

    async fn pool(&self, id: &str) -> R<IdentityPoolRecord> {
        let c = self.c().await?;
        let p = c
            .identity
            .describe_identity_pool()
            .identity_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(IdentityPoolRecord {
            id: p.identity_pool_id.clone(),
            name: p.identity_pool_name.clone(),
            allow_unauthenticated: p.allow_unauthenticated_identities,
            classic_flow: p.allow_classic_flow,
            providers: p
                .cognito_identity_providers()
                .iter()
                .map(|x| (owned(x.provider_name()), owned(x.client_id())))
                .collect(),
            tags: pairs(p.identity_pool_tags()),
        })
    }

    async fn roles(&self, id: &str) -> R<(Option<String>, Option<String>)> {
        let c = self.c().await?;
        let out = c
            .identity
            .get_identity_pool_roles()
            .identity_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let role = |k: &str| out.roles().and_then(|r| r.get(k)).cloned();
        Ok((role("authenticated"), role("unauthenticated")))
    }

    async fn get_id(&self, pool: &str, provider: &str, token: &str) -> R<String> {
        let c = self.c().await?;
        let out = c
            .identity
            .get_id()
            .identity_pool_id(pool)
            .set_logins(Some(logins(provider, token)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.identity_id().unwrap_or_default().to_owned())
    }

    async fn credentials(&self, identity_id: &str, provider: &str, token: &str) -> R<Credentials> {
        let c = self.c().await?;
        let out = c
            .identity
            .get_credentials_for_identity()
            .identity_id(identity_id)
            .set_logins(Some(logins(provider, token)))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .credentials()
            .map(|x| Credentials {
                access_key_id: x.access_key_id.clone(),
                secret_key: x.secret_key.clone(),
                session_token: x.session_token.clone(),
                expiration: iso(x.expiration()),
            })
            .unwrap_or_default())
    }

    async fn caller(&self, creds: &Credentials) -> R<Option<String>> {
        let c = self.c().await?;
        let keys = aws_credential_types::Credentials::new(
            creds.access_key_id.clone().unwrap_or_default(),
            creds.secret_key.clone().unwrap_or_default(),
            creds.session_token.clone(),
            None,
            "cognito-identity",
        );
        let config = c
            .sts
            .config()
            .to_builder()
            .credentials_provider(keys)
            .timeout_config(
                TimeoutConfig::builder()
                    .connect_timeout(Duration::from_secs(2))
                    .operation_attempt_timeout(Duration::from_secs(10))
                    .build(),
            )
            .build();
        let sts = aws_sdk_sts::Client::from_conf(config);
        let out = sts
            .get_caller_identity()
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(owned(out.arn()))
    }

    async fn create_pool(&self, b: &IdentityPoolInput) -> R<String> {
        let c = self.c().await?;
        let providers = providers_of(b);
        let out = c
            .identity
            .create_identity_pool()
            .identity_pool_name(&b.name)
            .allow_unauthenticated_identities(b.allow_unauthenticated)
            .allow_classic_flow(false)
            .set_cognito_identity_providers((!providers.is_empty()).then_some(providers))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out.identity_pool_id.clone())
    }

    async fn update_pool(&self, id: &str, b: &IdentityPoolInput) -> R<()> {
        let c = self.c().await?;
        let p = c
            .identity
            .describe_identity_pool()
            .identity_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        c.identity
            .update_identity_pool()
            .identity_pool_id(id)
            .identity_pool_name(&b.name)
            .allow_unauthenticated_identities(b.allow_unauthenticated)
            .set_allow_classic_flow(p.allow_classic_flow)
            .set_cognito_identity_providers(Some(providers_of(b)))
            .set_supported_login_providers(p.supported_login_providers.clone())
            .set_developer_provider_name(p.developer_provider_name.clone())
            .set_open_id_connect_provider_arns(p.open_id_connect_provider_arns.clone())
            .set_saml_provider_arns(p.saml_provider_arns.clone())
            .set_identity_pool_tags(p.identity_pool_tags.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_pool(&self, id: &str) -> R<()> {
        let c = self.c().await?;
        c.identity
            .delete_identity_pool()
            .identity_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn set_roles(
        &self,
        id: &str,
        authenticated: Option<&str>,
        unauthenticated: Option<&str>,
    ) -> R<()> {
        let c = self.c().await?;
        let current = c
            .identity
            .get_identity_pool_roles()
            .identity_pool_id(id)
            .send()
            .await
            .map_err(aws_failure)?;
        let mut roles = HashMap::new();
        if let Some(a) = authenticated {
            roles.insert("authenticated".to_owned(), a.to_owned());
        }
        if let Some(u) = unauthenticated {
            roles.insert("unauthenticated".to_owned(), u.to_owned());
        }
        c.identity
            .set_identity_pool_roles()
            .identity_pool_id(id)
            .set_roles(Some(roles))
            .set_role_mappings(current.role_mappings.clone())
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

// ---------------------------------------------------------------- IAM and Lambda

pub struct AwsRoleStore {
    aws: AwsClients,
}

impl AwsRoleStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl RoleStore for AwsRoleStore {
    async fn trust(&self, name: &str) -> R<Option<String>> {
        let c = self.aws.get().await?;
        match c.iam.get_role().role_name(name).send().await {
            Ok(out) => Ok(Some(
                out.role()
                    .and_then(|r| r.assume_role_policy_document())
                    .unwrap_or_default()
                    .to_owned(),
            )),
            Err(e) => {
                let f = aws_failure(e);
                if matches!(
                    f.code.as_deref(),
                    Some("NoSuchEntity" | "NoSuchEntityException")
                ) {
                    Ok(None)
                } else {
                    Err(f.into())
                }
            }
        }
    }

    async fn policies(&self, name: &str) -> R<Vec<(String, String)>> {
        let c = self.aws.get().await?;
        let mut out = Vec::new();
        let inline = c
            .iam
            .list_role_policies()
            .role_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        for policy in inline.policy_names() {
            let p = c
                .iam
                .get_role_policy()
                .role_name(name)
                .policy_name(policy)
                .send()
                .await
                .map_err(aws_failure)?;
            out.push((policy.clone(), p.policy_document().to_owned()));
        }
        let attached = c
            .iam
            .list_attached_role_policies()
            .role_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        for a in attached.attached_policies() {
            let Some(arn) = a.policy_arn().filter(|a| !a.is_empty()) else {
                continue;
            };
            if arn.starts_with("arn:aws:iam::aws:policy/") {
                continue;
            }
            let meta = c
                .iam
                .get_policy()
                .policy_arn(arn)
                .send()
                .await
                .map_err(aws_failure)?;
            let version = c
                .iam
                .get_policy_version()
                .policy_arn(arn)
                .set_version_id(
                    meta.policy()
                        .and_then(|p| p.default_version_id())
                        .map(str::to_owned),
                )
                .send()
                .await
                .map_err(aws_failure)?;
            let doc = version
                .policy_version()
                .and_then(|v| v.document())
                .unwrap_or_default();
            out.push((a.policy_name().unwrap_or(arn).to_owned(), doc.to_owned()));
        }
        Ok(out)
    }
}

pub struct AwsFunctionStore {
    aws: AwsClients,
}

impl AwsFunctionStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl FunctionStore for AwsFunctionStore {
    async fn exists(&self, arn: &str) -> bool {
        let Ok(c) = self.aws.get().await else {
            return false;
        };
        c.lambda
            .get_function_configuration()
            .function_name(arn)
            .send()
            .await
            .is_ok()
    }

    async fn policy(&self, arn: &str) -> R<Option<String>> {
        let c = self.aws.get().await?;
        match c.lambda.get_policy().function_name(arn).send().await {
            Ok(out) => Ok(owned(out.policy())),
            Err(e) => {
                let f = aws_failure(e);
                if f.code.as_deref() == Some("ResourceNotFoundException") {
                    Ok(None)
                } else {
                    Err(f.into())
                }
            }
        }
    }

    async fn allow_cognito(&self, function: &str, statement_id: &str, source_arn: &str) -> R<()> {
        let c = self.aws.get().await?;
        c.lambda
            .add_permission()
            .function_name(function)
            .statement_id(statement_id)
            .action("lambda:InvokeFunction")
            .principal("cognito-idp.amazonaws.com")
            .source_arn(source_arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}

// ---------------------------------------------------------------- the pool's keys

pub struct EmulatorKeys {
    aws: AwsClients,
}

impl EmulatorKeys {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

#[async_trait]
impl KeyFetcher for EmulatorKeys {
    async fn get_json(&self, url: &str) -> Result<Value, String> {
        let c = self.aws.get().await.map_err(|e| e.to_string())?;
        let cert = reqwest::Certificate::from_pem(&c.ca_pem).map_err(|e| e.to_string())?;
        let client = reqwest::Client::builder()
            .add_root_certificate(cert)
            .tls_built_in_root_certs(false)
            .timeout(Duration::from_secs(10))
            .build()
            .map_err(|e| e.to_string())?;
        let res = client.get(url).send().await.map_err(|e| e.to_string())?;
        let status = res.status().as_u16();
        let text = res.text().await.map_err(|e| e.to_string())?;
        if status >= 400 {
            return Err(format!("HTTP {status}"));
        }
        serde_json::from_str(&text).map_err(|e| e.to_string())
    }
}
