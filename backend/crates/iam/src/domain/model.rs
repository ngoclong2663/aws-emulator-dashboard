/// The emulator's own identity: the console signs with its keys, and it has full access.
pub const EMULATOR_USER: &str = "emulator";

#[derive(Debug, Clone)]
pub struct AttachedPolicy {
    pub name: String,
    pub arn: String,
}

#[derive(Debug, Clone)]
pub struct InlinePolicy {
    pub name: String,
    /// Pretty-printed JSON.
    pub document: String,
}

#[derive(Debug, Clone)]
pub struct User {
    pub name: String,
    pub arn: String,
    pub path: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AccessKey {
    pub id: String,
    pub status: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct UserDetails {
    pub user: User,
    pub groups: Vec<String>,
    pub attached: Vec<AttachedPolicy>,
    pub inline: Vec<InlinePolicy>,
    pub access_keys: Vec<AccessKey>,
}

#[derive(Debug, Clone)]
pub struct NewAccessKey {
    pub id: String,
    pub secret: String,
    pub user_name: String,
}

#[derive(Debug, Clone)]
pub struct Role {
    pub name: String,
    pub arn: String,
    pub path: String,
    pub description: Option<String>,
    pub created_at: Option<String>,
    /// Raw (URL-encoded) trust policy as IAM returns it.
    pub trust_policy_raw: String,
    pub max_session_duration: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct RoleDetails {
    pub role: Role,
    pub attached: Vec<AttachedPolicy>,
    pub inline: Vec<InlinePolicy>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PolicyScope {
    Local,
    Aws,
}

#[derive(Debug, Clone)]
pub struct Policy {
    pub name: String,
    pub arn: String,
    pub description: Option<String>,
    pub attachment_count: i32,
    pub default_version_id: Option<String>,
    pub created_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct PolicyEntities {
    pub users: Vec<String>,
    pub roles: Vec<String>,
    pub groups: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct PolicyDetails {
    pub policy: Policy,
    pub document: String,
    pub entities: PolicyEntities,
}

#[derive(Debug, Clone)]
pub struct PolicyVersion {
    pub id: String,
    pub is_default: bool,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Group {
    pub name: String,
    pub arn: String,
    pub path: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct GroupDetails {
    pub group: Group,
    pub members: Vec<String>,
    pub attached: Vec<AttachedPolicy>,
    pub inline: Vec<InlinePolicy>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IdentityKind {
    User,
    Role,
    Group,
}

#[derive(Debug, Clone)]
pub struct SimulationResult {
    pub action: String,
    pub resource: String,
    pub decision: String,
    pub matched: Vec<String>,
}
