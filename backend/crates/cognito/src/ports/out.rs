use async_trait::async_trait;
use serde_json::Value;

use crate::{
    domain::{
        ClientInput, ClientRecord, Credentials, GroupInput, IdentityPoolInput, IdentityPoolRecord,
        PoolGroup, PoolRecord, ResourceServer, ResourceServerInput, Started, UserActionInput,
        UserInput, UserPoolInput, UserPoolSummary, UserRecord,
    },
    error::CognitoError,
};

pub type R<T> = Result<T, CognitoError>;

/// Cognito user pools. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait UserPoolStore: Send + Sync + 'static {
    /// Up to 600 pools (pages of 60), in AWS's order.
    async fn pools(&self) -> R<Vec<UserPoolSummary>>;
    async fn pool(&self, id: &str) -> R<PoolRecord>;
    /// The IDs of up to 60 app clients.
    async fn client_ids(&self, pool: &str) -> R<Vec<String>>;
    async fn client(&self, pool: &str, id: &str) -> R<ClientRecord>;
    /// Up to 60 groups.
    async fn groups(&self, pool: &str) -> R<Vec<PoolGroup>>;
    /// Up to 50 resource servers.
    async fn resource_servers(&self, pool: &str) -> R<Vec<ResourceServer>>;
    /// Up to 60 users, matching a filter when given.
    async fn users(&self, pool: &str, filter: Option<&str>) -> R<Vec<UserRecord>>;
    /// The names of up to 60 groups of a user.
    async fn user_groups(&self, pool: &str, username: &str) -> R<Vec<String>>;

    /// InitiateAuth (or AdminInitiateAuth, with `admin`) with the password flow.
    async fn initiate(
        &self,
        admin: bool,
        pool: &str,
        client: &str,
        params: Vec<(String, String)>,
    ) -> R<Started>;
    /// RespondToAuthChallenge (or the Admin call) to NEW_PASSWORD_REQUIRED.
    async fn respond(
        &self,
        admin: bool,
        pool: &str,
        client: &str,
        session: Option<String>,
        responses: Vec<(String, String)>,
    ) -> R<Started>;

    async fn create_pool(&self, b: &UserPoolInput) -> R<String>;
    /// DescribeUserPool, then UpdateUserPool with every setting it read and the console's changes.
    async fn update_pool(&self, id: &str, b: &UserPoolInput) -> R<()>;
    async fn delete_pool(&self, id: &str) -> R<()>;
    async fn create_client(&self, b: &ClientInput) -> R<String>;
    /// DescribeUserPoolClient, then UpdateUserPoolClient with every setting it read.
    async fn update_client(&self, id: &str, b: &ClientInput) -> R<()>;
    async fn delete_client(&self, pool: &str, id: &str) -> R<()>;
    async fn create_user(&self, b: &UserInput) -> R<()>;
    async fn delete_user(&self, pool: &str, username: &str) -> R<()>;
    async fn user_action(&self, b: &UserActionInput) -> R<()>;
    /// GetGroup: whether the group is there (the raw error otherwise).
    async fn get_group(&self, pool: &str, name: &str) -> R<()>;
    async fn put_group(&self, exists: bool, b: &GroupInput) -> R<()>;
    async fn delete_group(&self, pool: &str, name: &str) -> R<()>;
    async fn create_domain(&self, pool: &str, domain: &str) -> R<()>;
    async fn delete_domain(&self, pool: &str, domain: &str) -> R<()>;
    async fn get_resource_server(&self, pool: &str, identifier: &str) -> R<()>;
    async fn put_resource_server(&self, exists: bool, b: &ResourceServerInput) -> R<()>;
    async fn delete_resource_server(&self, pool: &str, identifier: &str) -> R<()>;
}

/// Cognito identity pools, and who temporary credentials are (STS).
#[async_trait]
pub trait IdentityStore: Send + Sync + 'static {
    /// Up to 600 identity pools: (ID, name).
    async fn pools(&self) -> R<Vec<(String, String)>>;
    async fn pool(&self, id: &str) -> R<IdentityPoolRecord>;
    /// The authenticated and unauthenticated roles.
    async fn roles(&self, id: &str) -> R<(Option<String>, Option<String>)>;
    async fn get_id(&self, pool: &str, provider: &str, token: &str) -> R<String>;
    async fn credentials(&self, identity_id: &str, provider: &str, token: &str) -> R<Credentials>;
    /// GetCallerIdentity with these credentials, on a client made for this call only.
    async fn caller(&self, creds: &Credentials) -> R<Option<String>>;
    async fn create_pool(&self, b: &IdentityPoolInput) -> R<String>;
    /// DescribeIdentityPool, then UpdateIdentityPool keeping what the console doesn't show.
    async fn update_pool(&self, id: &str, b: &IdentityPoolInput) -> R<()>;
    async fn delete_pool(&self, id: &str) -> R<()>;
    /// GetIdentityPoolRoles, then SetIdentityPoolRoles keeping the role mappings.
    async fn set_roles(
        &self,
        id: &str,
        authenticated: Option<&str>,
        unauthenticated: Option<&str>,
    ) -> R<()>;
}

/// IAM roles, for identity pools.
#[async_trait]
pub trait RoleStore: Send + Sync + 'static {
    /// The role's trust policy as IAM returns it, or None when there is no such role.
    async fn trust(&self, name: &str) -> R<Option<String>>;
    /// The documents of its inline policies (by name), then of its customer managed policies
    /// (by name, or ARN), as IAM returns them.
    async fn policies(&self, name: &str) -> R<Vec<(String, String)>>;
}

/// Lambda, for triggers.
#[async_trait]
pub trait FunctionStore: Send + Sync + 'static {
    /// Whether GetFunctionConfiguration answers.
    async fn exists(&self, arn: &str) -> bool;
    /// The resource policy, or None when the function has none.
    async fn policy(&self, arn: &str) -> R<Option<String>>;
    async fn allow_cognito(&self, function: &str, statement_id: &str, source_arn: &str) -> R<()>;
}

/// The emulator's own HTTPS documents (a pool's keys), trusting its certificate.
#[async_trait]
pub trait KeyFetcher: Send + Sync + 'static {
    /// The JSON at this URL, or why it couldn't be read.
    async fn get_json(&self, url: &str) -> Result<Value, String>;
}
