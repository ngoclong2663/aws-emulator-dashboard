use async_trait::async_trait;

use crate::{
    domain::{
        AccessKey, AttachedPolicy, Group, IdentityKind, InlinePolicy, NewAccessKey, Policy,
        PolicyEntities, PolicyScope, PolicyVersion, Role, SimulationResult, User,
    },
    error::IamError,
};

/// What the IAM module needs: granular IAM calls. Cleanup rules live in the use cases.
#[async_trait]
pub trait IdentityStore: Send + Sync + 'static {
    // Users
    async fn list_users(&self) -> Result<Vec<User>, IamError>;
    async fn get_user(&self, name: &str) -> Result<User, IamError>;
    async fn user_groups(&self, name: &str) -> Result<Vec<String>, IamError>;
    async fn user_attached(&self, name: &str) -> Result<Vec<AttachedPolicy>, IamError>;
    async fn user_inline(&self, name: &str) -> Result<Vec<InlinePolicy>, IamError>;
    async fn access_keys(&self, name: &str) -> Result<Vec<AccessKey>, IamError>;
    async fn create_user(&self, name: &str, path: &str) -> Result<(), IamError>;
    async fn delete_user(&self, name: &str) -> Result<(), IamError>;
    async fn remove_user_from_group(&self, name: &str, group: &str) -> Result<(), IamError>;
    async fn attach_user_policy(&self, name: &str, arn: &str) -> Result<(), IamError>;
    async fn detach_user_policy(&self, name: &str, arn: &str) -> Result<(), IamError>;
    async fn delete_user_inline(&self, name: &str, policy: &str) -> Result<(), IamError>;
    async fn delete_login_profile(&self, name: &str) -> Result<(), IamError>;
    async fn create_access_key(&self, name: &str) -> Result<NewAccessKey, IamError>;
    async fn update_access_key(
        &self,
        name: &str,
        key_id: &str,
        active: bool,
    ) -> Result<(), IamError>;
    async fn delete_access_key(&self, name: &str, key_id: &str) -> Result<(), IamError>;
    // Roles
    async fn list_roles(&self) -> Result<Vec<Role>, IamError>;
    async fn get_role(&self, name: &str) -> Result<Role, IamError>;
    async fn role_attached(&self, name: &str) -> Result<Vec<AttachedPolicy>, IamError>;
    async fn role_inline(&self, name: &str) -> Result<Vec<InlinePolicy>, IamError>;
    async fn role_instance_profiles(&self, name: &str) -> Result<Vec<String>, IamError>;
    async fn create_role(
        &self,
        name: &str,
        trust_policy: &str,
        description: Option<&str>,
    ) -> Result<(), IamError>;
    async fn delete_role(&self, name: &str) -> Result<(), IamError>;
    async fn attach_role_policy(&self, name: &str, arn: &str) -> Result<(), IamError>;
    async fn detach_role_policy(&self, name: &str, arn: &str) -> Result<(), IamError>;
    async fn delete_role_inline(&self, name: &str, policy: &str) -> Result<(), IamError>;
    async fn remove_role_from_profile(&self, name: &str, profile: &str) -> Result<(), IamError>;
    // Policies
    async fn list_policies(&self, scope: PolicyScope) -> Result<Vec<Policy>, IamError>;
    async fn get_policy(&self, arn: &str) -> Result<Policy, IamError>;
    async fn policy_document(&self, arn: &str, version_id: &str) -> Result<String, IamError>;
    async fn policy_entities(&self, arn: &str) -> Result<PolicyEntities, IamError>;
    async fn policy_versions(&self, arn: &str) -> Result<Vec<PolicyVersion>, IamError>;
    async fn delete_policy_version(&self, arn: &str, version_id: &str) -> Result<(), IamError>;
    async fn detach_group_policy(&self, group: &str, arn: &str) -> Result<(), IamError>;
    /// The new version becomes the default. Returns its ID.
    async fn create_policy_version(&self, arn: &str, document: &str) -> Result<String, IamError>;
    async fn set_default_version(&self, arn: &str, version_id: &str) -> Result<(), IamError>;
    async fn simulate(
        &self,
        principal_arn: &str,
        actions: &[String],
        resources: &[String],
    ) -> Result<Vec<SimulationResult>, IamError>;
    // Groups
    async fn list_groups(&self) -> Result<Vec<Group>, IamError>;
    /// The group and its members.
    async fn get_group(&self, name: &str) -> Result<(Group, Vec<String>), IamError>;
    async fn group_attached(&self, name: &str) -> Result<Vec<AttachedPolicy>, IamError>;
    async fn group_inline(&self, name: &str) -> Result<Vec<InlinePolicy>, IamError>;
    async fn create_group(&self, name: &str, path: &str) -> Result<(), IamError>;
    async fn delete_group(&self, name: &str) -> Result<(), IamError>;
    async fn add_user_to_group(&self, name: &str, group: &str) -> Result<(), IamError>;
    async fn attach_group_policy(&self, group: &str, arn: &str) -> Result<(), IamError>;
    // Inline policies, on any identity
    async fn put_inline(
        &self,
        kind: IdentityKind,
        name: &str,
        policy: &str,
        document: &str,
    ) -> Result<(), IamError>;
    async fn delete_group_inline(&self, name: &str, policy: &str) -> Result<(), IamError>;
    async fn create_policy(
        &self,
        name: &str,
        document: &str,
        description: Option<&str>,
    ) -> Result<String, IamError>;
    async fn delete_policy(&self, arn: &str) -> Result<(), IamError>;
}
