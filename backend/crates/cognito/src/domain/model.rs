//! The shapes of `web/src/features/cognito/types.ts`, the requests the console takes, and what
//! the ports read from Cognito, IAM and Lambda.

use serde::Serialize;
use serde_json::Value;

// ---------------------------------------------------------------- replies

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Check {
    pub step: String,
    pub result: String,
    pub text: String,
}

pub fn check(step: &str, result: &str, text: impl Into<String>) -> Check {
    Check {
        step: step.to_owned(),
        result: result.to_owned(),
        text: text.into(),
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct UserPoolSummary {
    pub id: String,
    pub name: String,
    pub created: Option<String>,
    pub modified: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PasswordPolicy {
    pub min_length: i64,
    pub require_uppercase: bool,
    pub require_lowercase: bool,
    pub require_numbers: bool,
    pub require_symbols: bool,
    pub temporary_days: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolClient {
    pub id: String,
    pub name: String,
    pub has_secret: bool,
    pub flows: Vec<String>,
    pub oauth_flows: Vec<String>,
    pub scopes: Vec<String>,
    pub callback_urls: Vec<String>,
    pub access_seconds: Option<i64>,
    pub id_seconds: Option<i64>,
    pub refresh_seconds: Option<i64>,
    pub sign_in: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolGroup {
    pub name: String,
    pub description: String,
    pub precedence: Option<i64>,
    pub role_arn: Option<String>,
    pub created: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trigger {
    pub name: String,
    pub label: String,
    pub function_arn: String,
    pub function_name: String,
    pub exists: bool,
    pub allowed: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Scope {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResourceServer {
    pub identifier: String,
    pub name: String,
    pub scopes: Vec<Scope>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CustomAttribute {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub mutable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Domain {
    pub domain: String,
    pub token_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPool {
    pub id: String,
    pub name: String,
    pub arn: String,
    pub created: Option<String>,
    pub modified: Option<String>,
    pub issuer: String,
    pub jwks_url: String,
    pub aws_issuer: String,
    pub username_attributes: Vec<String>,
    pub auto_verified: Vec<String>,
    pub admin_create_only: bool,
    pub mfa: String,
    pub deletion_protection: bool,
    pub estimated_users: i64,
    pub password_policy: PasswordPolicy,
    pub custom_attributes: Vec<CustomAttribute>,
    pub clients: Vec<PoolClient>,
    pub groups: Vec<PoolGroup>,
    pub triggers: Vec<Trigger>,
    pub domain: Option<Domain>,
    pub resource_servers: Vec<ResourceServer>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Attribute {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolUser {
    pub username: String,
    pub sub: Option<String>,
    pub email: Option<String>,
    pub email_verified: bool,
    pub status: String,
    pub enabled: bool,
    pub groups: Vec<String>,
    pub attributes: Vec<Attribute>,
    pub created: Option<String>,
    pub modified: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DecodedToken {
    pub header: Value,
    pub claims: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SignInResult {
    pub result: String,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub flow: Option<String>,
    pub challenge: Option<String>,
    pub id_token: Option<String>,
    pub access_token: Option<String>,
    pub has_refresh_token: bool,
    pub expires_in: Option<i64>,
    pub id: Option<DecodedToken>,
    pub access: Option<DecodedToken>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityRole {
    pub arn: String,
    pub name: String,
    pub exists: bool,
    pub checks: Vec<Check>,
    pub trust: Option<String>,
    pub sub_variable: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct IdentityPoolSummary {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityProvider {
    pub provider_name: String,
    pub pool_id: String,
    pub client_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentityPool {
    pub id: String,
    pub name: String,
    pub allow_unauthenticated: bool,
    pub classic_flow: bool,
    pub providers: Vec<IdentityProvider>,
    pub authenticated: Option<IdentityRole>,
    pub unauthenticated: Option<IdentityRole>,
    pub trust_template: String,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialsResult {
    pub result: String,
    pub verdict: String,
    pub checks: Vec<Check>,
    pub identity_id: Option<String>,
    pub role_arn: Option<String>,
    pub caller_arn: Option<String>,
    pub access_key_id: Option<String>,
    pub expiration: Option<String>,
}

// ---------------------------------------------------------------- what the ports read

/// DescribeUserPool, the parts the console reads.
#[derive(Debug, Clone, Default)]
pub struct PoolRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub arn: Option<String>,
    pub created: Option<String>,
    pub modified: Option<String>,
    pub username_attributes: Vec<String>,
    pub auto_verified: Vec<String>,
    pub admin_create_only: Option<bool>,
    pub mfa: Option<String>,
    pub deletion_protection: Option<String>,
    pub estimated_users: Option<i64>,
    pub min_length: Option<i64>,
    pub require_uppercase: Option<bool>,
    pub require_lowercase: Option<bool>,
    pub require_numbers: Option<bool>,
    pub require_symbols: Option<bool>,
    pub temporary_days: Option<i64>,
    /// Every attribute of the schema: name, type, mutable.
    pub schema: Vec<(Option<String>, Option<String>, Option<bool>)>,
    /// The Lambda config's string fields the console knows, as (name, function ARN).
    pub lambda: Vec<(String, String)>,
    /// PreTokenGenerationConfig.LambdaArn.
    pub pre_token_arn: Option<String>,
    pub domain: Option<String>,
    pub tags: Vec<(String, String)>,
}

/// DescribeUserPoolClient, without anything of the secret but whether there is one.
#[derive(Debug, Clone, Default)]
pub struct ClientRecord {
    pub id: Option<String>,
    pub name: Option<String>,
    pub secret: Option<String>,
    pub flows: Vec<String>,
    pub oauth_flows: Vec<String>,
    pub scopes: Vec<String>,
    pub callback_urls: Vec<String>,
    pub access_validity: Option<i64>,
    pub id_validity: Option<i64>,
    pub refresh_validity: Option<i64>,
    pub access_unit: Option<String>,
    pub id_unit: Option<String>,
    pub refresh_unit: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct UserRecord {
    pub username: Option<String>,
    pub attributes: Vec<(Option<String>, Option<String>)>,
    pub status: Option<String>,
    pub enabled: Option<bool>,
    pub created: Option<String>,
    pub modified: Option<String>,
}

/// InitiateAuth or RespondToAuthChallenge.
#[derive(Debug, Clone, Default)]
pub struct Started {
    pub challenge: Option<String>,
    pub session: Option<String>,
    pub tokens: Option<Tokens>,
}

#[derive(Debug, Clone, Default)]
pub struct Tokens {
    pub id_token: Option<String>,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub expires_in: Option<i64>,
}

#[derive(Debug, Clone, Default)]
pub struct IdentityPoolRecord {
    pub id: String,
    pub name: String,
    pub allow_unauthenticated: bool,
    pub classic_flow: Option<bool>,
    /// (provider name, client ID).
    pub providers: Vec<(Option<String>, Option<String>)>,
    pub tags: Vec<(String, String)>,
}

/// Temporary credentials, kept on the server: only the access key ID is answered.
#[derive(Clone, Default)]
pub struct Credentials {
    pub access_key_id: Option<String>,
    pub secret_key: Option<String>,
    pub session_token: Option<String>,
    pub expiration: Option<String>,
}

// ---------------------------------------------------------------- requests

#[derive(Debug, Clone)]
pub struct SignInInput {
    pub pool_id: String,
    pub client_id: String,
    pub username: String,
    pub password: String,
    pub new_password: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CredentialsInput {
    pub identity_pool_id: String,
    pub id_token: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TriggerInput {
    pub name: String,
    pub function_arn: String,
}

#[derive(Debug, Clone)]
pub struct UserPoolInput {
    pub id: Option<String>,
    pub name: String,
    pub username_attributes: Vec<String>,
    pub min_length: i64,
    pub require_uppercase: bool,
    pub require_lowercase: bool,
    pub require_numbers: bool,
    pub require_symbols: bool,
    pub temporary_days: i64,
    pub admin_create_only: bool,
    pub deletion_protection: bool,
    pub triggers: Vec<TriggerInput>,
}

#[derive(Debug, Clone)]
pub struct ClientInput {
    pub pool_id: String,
    pub id: Option<String>,
    pub name: String,
    pub generate_secret: bool,
    pub flows: Vec<String>,
    pub oauth_flows: Vec<String>,
    pub scopes: Vec<String>,
    pub callback_urls: Vec<String>,
    pub access_minutes: i64,
    pub id_minutes: i64,
    pub refresh_days: i64,
}

#[derive(Debug, Clone)]
pub struct UserInput {
    pub pool_id: String,
    pub username: String,
    pub email: String,
    pub email_verified: bool,
    pub password: String,
    pub permanent: bool,
}

#[derive(Debug, Clone)]
pub enum UserAction {
    Confirm,
    Enable,
    Disable,
    SetPassword { password: String, permanent: bool },
    AddToGroup(String),
    RemoveFromGroup(String),
}

#[derive(Debug, Clone)]
pub struct UserActionInput {
    pub pool_id: String,
    pub username: String,
    pub action: UserAction,
}

#[derive(Debug, Clone)]
pub struct GroupInput {
    pub pool_id: String,
    pub name: String,
    pub description: String,
    pub precedence: Option<i64>,
    pub role_arn: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ScopeInput {
    pub name: String,
    pub description: String,
}

#[derive(Debug, Clone)]
pub struct ResourceServerInput {
    pub pool_id: String,
    pub identifier: String,
    pub name: String,
    pub scopes: Vec<ScopeInput>,
}

#[derive(Debug, Clone)]
pub struct IdentityPoolInput {
    pub id: Option<String>,
    pub name: String,
    pub allow_unauthenticated: bool,
    /// (user pool ID, client ID).
    pub providers: Vec<(String, String)>,
    pub authenticated_role_arn: Option<String>,
    pub unauthenticated_role_arn: Option<String>,
}
