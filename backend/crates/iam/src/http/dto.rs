//! DTOs. JSON is camelCase, matching `web/src/features/iam/types.ts`.

use serde::{Deserialize, Serialize};
use validator::Validate;

use crate::domain::{
    AccessKey, AttachedPolicy, EMULATOR_USER, Group, GroupDetails, InlinePolicy, NewAccessKey,
    Policy, PolicyDetails, PolicyVersion, Role, RoleDetails, SimulationResult, User, UserDetails,
    rules::{is_aws_managed, is_service_linked, pretty_policy, trusted_entities},
};

fn root_path() -> String {
    "/".into()
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateUserRequest {
    #[validate(length(min = 1, max = 64, message = "Enter a user name"))]
    pub name: String,
    #[serde(default = "root_path")]
    pub path: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateRoleRequest {
    #[validate(length(min = 1, max = 64, message = "Enter a role name"))]
    pub name: String,
    #[serde(default)]
    #[validate(length(max = 1000))]
    pub description: String,
    #[validate(length(min = 1, message = "Enter a policy document"))]
    pub trust_policy: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreatePolicyRequest {
    #[validate(length(min = 1, max = 128, message = "Enter a policy name"))]
    pub name: String,
    #[serde(default)]
    #[validate(length(max = 1000))]
    pub description: String,
    #[validate(length(min = 1, message = "Enter a policy document"))]
    pub document: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct AttachPoliciesRequest {
    #[validate(length(min = 1, max = 20, message = "Attach 1 to 20 policies at a time"))]
    pub policy_arns: Vec<String>,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct DetachPolicyRequest {
    #[validate(length(min = 1, message = "Not a policy ARN"))]
    pub policy_arn: String,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
pub enum KeyStatus {
    Active,
    Inactive,
}

#[derive(Debug, Deserialize, Validate)]
pub struct AccessKeyStatusRequest {
    pub status: KeyStatus,
}

#[derive(Debug, Deserialize, Validate)]
pub struct PoliciesQuery {
    pub scope: Option<String>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct ArnQuery {
    #[serde(default)]
    #[validate(length(min = 1, message = "arn is required"))]
    pub arn: String,
}

#[derive(Serialize)]
pub struct AttachedDto {
    name: String,
    arn: String,
}

impl From<AttachedPolicy> for AttachedDto {
    fn from(p: AttachedPolicy) -> Self {
        Self {
            name: p.name,
            arn: p.arn,
        }
    }
}

#[derive(Serialize)]
pub struct InlineDto {
    name: String,
    document: String,
}

impl From<InlinePolicy> for InlineDto {
    fn from(p: InlinePolicy) -> Self {
        Self {
            name: p.name,
            document: p.document,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserDto {
    name: String,
    arn: String,
    path: String,
    created_at: Option<String>,
    is_emulator_user: bool,
}

impl From<User> for UserDto {
    fn from(u: User) -> Self {
        Self {
            is_emulator_user: u.name == EMULATOR_USER,
            name: u.name,
            arn: u.arn,
            path: u.path,
            created_at: u.created_at,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessKeyDto {
    id: String,
    status: String,
    created_at: Option<String>,
}

impl From<AccessKey> for AccessKeyDto {
    fn from(k: AccessKey) -> Self {
        Self {
            id: k.id,
            status: k.status,
            created_at: k.created_at,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UserDetailsDto {
    #[serde(flatten)]
    user: UserDto,
    groups: Vec<String>,
    attached: Vec<AttachedDto>,
    inline: Vec<InlineDto>,
    access_keys: Vec<AccessKeyDto>,
}

impl From<UserDetails> for UserDetailsDto {
    fn from(d: UserDetails) -> Self {
        Self {
            user: d.user.into(),
            groups: d.groups,
            attached: d.attached.into_iter().map(Into::into).collect(),
            inline: d.inline.into_iter().map(Into::into).collect(),
            access_keys: d.access_keys.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAccessKeyDto {
    id: String,
    secret: String,
    user_name: String,
}

impl From<NewAccessKey> for NewAccessKeyDto {
    fn from(k: NewAccessKey) -> Self {
        Self {
            id: k.id,
            secret: k.secret,
            user_name: k.user_name,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleDto {
    name: String,
    arn: String,
    path: String,
    description: Option<String>,
    created_at: Option<String>,
    trusted_entities: Vec<String>,
    service_linked: bool,
}

impl From<&Role> for RoleDto {
    fn from(r: &Role) -> Self {
        Self {
            name: r.name.clone(),
            arn: r.arn.clone(),
            path: r.path.clone(),
            description: r.description.clone(),
            created_at: r.created_at.clone(),
            trusted_entities: trusted_entities(&r.trust_policy_raw),
            service_linked: is_service_linked(&r.path),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RoleDetailsDto {
    #[serde(flatten)]
    role: RoleDto,
    trust_policy: String,
    max_session_duration: Option<i32>,
    attached: Vec<AttachedDto>,
    inline: Vec<InlineDto>,
}

impl From<RoleDetails> for RoleDetailsDto {
    fn from(d: RoleDetails) -> Self {
        Self {
            role: (&d.role).into(),
            trust_policy: pretty_policy(&d.role.trust_policy_raw),
            max_session_duration: d.role.max_session_duration,
            attached: d.attached.into_iter().map(Into::into).collect(),
            inline: d.inline.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyDto {
    name: String,
    arn: String,
    description: Option<String>,
    attachment_count: i32,
    default_version_id: Option<String>,
    created_at: Option<String>,
    updated_at: Option<String>,
    aws_managed: bool,
}

impl From<Policy> for PolicyDto {
    fn from(p: Policy) -> Self {
        Self {
            aws_managed: is_aws_managed(&p.arn),
            name: p.name,
            arn: p.arn,
            description: p.description,
            attachment_count: p.attachment_count,
            default_version_id: p.default_version_id,
            created_at: p.created_at,
            updated_at: p.updated_at,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyDetailsDto {
    #[serde(flatten)]
    policy: PolicyDto,
    document: String,
    attached_users: Vec<String>,
    attached_roles: Vec<String>,
    attached_groups: Vec<String>,
}

impl From<PolicyDetails> for PolicyDetailsDto {
    fn from(d: PolicyDetails) -> Self {
        Self {
            policy: d.policy.into(),
            document: d.document,
            attached_users: d.entities.users,
            attached_roles: d.entities.roles,
            attached_groups: d.entities.groups,
        }
    }
}

#[derive(Debug, Deserialize, Validate)]
pub struct CreateGroupRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default = "root_path")]
    pub path: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct MemberRequest {
    #[serde(default)]
    pub user_name: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct InlinePolicyRequest {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub document: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct PolicyVersionRequest {
    #[serde(default)]
    pub document: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct DefaultVersionRequest {
    #[serde(default)]
    pub version_id: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct SimulateRequest {
    #[serde(default)]
    pub principal_arn: String,
    #[serde(default)]
    pub actions: Vec<String>,
    #[serde(default)]
    pub resources: Vec<String>,
}

#[derive(Debug, Deserialize, Validate)]
pub struct InlineQuery {
    #[serde(default)]
    #[validate(length(min = 1, max = 128, message = "policy is required"))]
    pub policy: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct VersionQuery {
    #[serde(default)]
    #[validate(length(min = 1, message = "arn is required"))]
    pub arn: String,
    #[serde(default)]
    pub version_id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupDto {
    name: String,
    arn: String,
    path: String,
    created_at: Option<String>,
}

impl From<Group> for GroupDto {
    fn from(g: Group) -> Self {
        Self {
            name: g.name,
            arn: g.arn,
            path: g.path,
            created_at: g.created_at,
        }
    }
}

#[derive(Serialize)]
pub struct GroupDetailsDto {
    #[serde(flatten)]
    group: GroupDto,
    members: Vec<String>,
    attached: Vec<AttachedDto>,
    inline: Vec<InlineDto>,
}

impl From<GroupDetails> for GroupDetailsDto {
    fn from(d: GroupDetails) -> Self {
        Self {
            group: d.group.into(),
            members: d.members,
            attached: d.attached.into_iter().map(Into::into).collect(),
            inline: d.inline.into_iter().map(Into::into).collect(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyVersionDto {
    id: String,
    is_default: bool,
    created_at: Option<String>,
    document: String,
}

impl From<(PolicyVersion, String)> for PolicyVersionDto {
    fn from((v, document): (PolicyVersion, String)) -> Self {
        Self {
            id: v.id,
            is_default: v.is_default,
            created_at: v.created_at,
            document,
        }
    }
}

#[derive(Serialize)]
pub struct SimulationDto {
    action: String,
    resource: String,
    decision: String,
    matched: Vec<String>,
}

impl From<SimulationResult> for SimulationDto {
    fn from(r: SimulationResult) -> Self {
        Self {
            action: r.action,
            resource: r.resource,
            decision: r.decision,
            matched: r.matched,
        }
    }
}
