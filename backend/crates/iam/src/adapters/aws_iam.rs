use async_trait::async_trait;
use aws_sdk_iam::types::{PolicyScopeType, StatusType};
use aws_smithy_types::date_time::{DateTime, Format};
use futures_util::future::try_join_all;
use shared::aws::{AwsClients, aws_failure};

use crate::{
    domain::{
        AccessKey, AttachedPolicy, Group, IdentityKind, InlinePolicy, NewAccessKey, Policy,
        PolicyEntities, PolicyScope, PolicyVersion, Role, SimulationResult, User,
        rules::pretty_policy,
    },
    error::IamError,
    ports::out::IdentityStore,
};

/// [`IdentityStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsIdentityStore {
    aws: AwsClients,
}

impl AwsIdentityStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }

    async fn iam(&self) -> Result<aws_sdk_iam::Client, IamError> {
        Ok(self.aws.get().await?.iam)
    }
}

fn iso(dt: &DateTime) -> Option<String> {
    dt.fmt(Format::DateTime).ok()
}

fn to_user(u: &aws_sdk_iam::types::User) -> User {
    User {
        name: u.user_name().to_owned(),
        arn: u.arn().to_owned(),
        path: u.path().to_owned(),
        created_at: iso(u.create_date()),
    }
}

fn to_role(r: &aws_sdk_iam::types::Role) -> Role {
    Role {
        name: r.role_name().to_owned(),
        arn: r.arn().to_owned(),
        path: r.path().to_owned(),
        description: r.description().map(str::to_owned),
        created_at: iso(r.create_date()),
        trust_policy_raw: r
            .assume_role_policy_document()
            .unwrap_or_default()
            .to_owned(),
        max_session_duration: r.max_session_duration(),
    }
}

fn to_policy(p: &aws_sdk_iam::types::Policy) -> Policy {
    Policy {
        name: p.policy_name().unwrap_or_default().to_owned(),
        arn: p.arn().unwrap_or_default().to_owned(),
        description: p.description().map(str::to_owned),
        attachment_count: p.attachment_count().unwrap_or(0),
        default_version_id: p.default_version_id().map(str::to_owned),
        created_at: p.create_date().and_then(iso),
        updated_at: p.update_date().and_then(iso),
    }
}

fn to_attached(p: &aws_sdk_iam::types::AttachedPolicy) -> AttachedPolicy {
    AttachedPolicy {
        name: p.policy_name().unwrap_or_default().to_owned(),
        arn: p.policy_arn().unwrap_or_default().to_owned(),
    }
}

fn to_group(g: &aws_sdk_iam::types::Group) -> Group {
    Group {
        name: g.group_name().to_owned(),
        arn: g.arn().to_owned(),
        path: g.path().to_owned(),
        created_at: iso(g.create_date()),
    }
}

#[async_trait]
impl IdentityStore for AwsIdentityStore {
    async fn list_users(&self) -> Result<Vec<User>, IamError> {
        let users = self
            .iam()
            .await?
            .list_users()
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(users.iter().map(to_user).collect())
    }

    async fn get_user(&self, name: &str) -> Result<User, IamError> {
        let out = self
            .iam()
            .await?
            .get_user()
            .user_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        out.user()
            .map(to_user)
            .ok_or_else(|| IamError::NotFound(format!("User {name} does not exist")))
    }

    async fn user_groups(&self, name: &str) -> Result<Vec<String>, IamError> {
        let groups = self
            .iam()
            .await?
            .list_groups_for_user()
            .user_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(groups.iter().map(|g| g.group_name().to_owned()).collect())
    }

    async fn user_attached(&self, name: &str) -> Result<Vec<AttachedPolicy>, IamError> {
        let items = self
            .iam()
            .await?
            .list_attached_user_policies()
            .user_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(items.iter().map(to_attached).collect())
    }

    async fn user_inline(&self, name: &str) -> Result<Vec<InlinePolicy>, IamError> {
        let iam = self.iam().await?;
        let names = iam
            .list_user_policies()
            .user_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        try_join_all(names.into_iter().map(|policy| {
            let iam = iam.clone();
            async move {
                let out = iam
                    .get_user_policy()
                    .user_name(name)
                    .policy_name(&policy)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok::<_, IamError>(InlinePolicy {
                    name: policy,
                    document: pretty_policy(out.policy_document()),
                })
            }
        }))
        .await
    }

    async fn access_keys(&self, name: &str) -> Result<Vec<AccessKey>, IamError> {
        let keys = self
            .iam()
            .await?
            .list_access_keys()
            .user_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(keys
            .iter()
            .map(|k| AccessKey {
                id: k.access_key_id().unwrap_or_default().to_owned(),
                status: k
                    .status()
                    .map(|s| s.as_str().to_owned())
                    .unwrap_or_else(|| "Active".into()),
                created_at: k.create_date().and_then(iso),
            })
            .collect())
    }

    async fn create_user(&self, name: &str, path: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .create_user()
            .user_name(name)
            .path(path)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_user(&self, name: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_user()
            .user_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn remove_user_from_group(&self, name: &str, group: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .remove_user_from_group()
            .user_name(name)
            .group_name(group)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn attach_user_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .attach_user_policy()
            .user_name(name)
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn detach_user_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .detach_user_policy()
            .user_name(name)
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_user_inline(&self, name: &str, policy: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_user_policy()
            .user_name(name)
            .policy_name(policy)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_login_profile(&self, name: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_login_profile()
            .user_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_access_key(&self, name: &str) -> Result<NewAccessKey, IamError> {
        let out = self
            .iam()
            .await?
            .create_access_key()
            .user_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        let key = out
            .access_key()
            .ok_or_else(|| IamError::Invalid("No key returned".into()))?;
        Ok(NewAccessKey {
            id: key.access_key_id().to_owned(),
            secret: key.secret_access_key().to_owned(),
            user_name: name.to_owned(),
        })
    }

    async fn update_access_key(
        &self,
        name: &str,
        key_id: &str,
        active: bool,
    ) -> Result<(), IamError> {
        let status = if active {
            StatusType::Active
        } else {
            StatusType::Inactive
        };
        self.iam()
            .await?
            .update_access_key()
            .user_name(name)
            .access_key_id(key_id)
            .status(status)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_access_key(&self, name: &str, key_id: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_access_key()
            .user_name(name)
            .access_key_id(key_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn list_roles(&self) -> Result<Vec<Role>, IamError> {
        let roles = self
            .iam()
            .await?
            .list_roles()
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(roles.iter().map(to_role).collect())
    }

    async fn get_role(&self, name: &str) -> Result<Role, IamError> {
        let out = self
            .iam()
            .await?
            .get_role()
            .role_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        out.role()
            .map(to_role)
            .ok_or_else(|| IamError::NotFound(format!("Role {name} does not exist")))
    }

    async fn role_attached(&self, name: &str) -> Result<Vec<AttachedPolicy>, IamError> {
        let items = self
            .iam()
            .await?
            .list_attached_role_policies()
            .role_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(items.iter().map(to_attached).collect())
    }

    async fn role_inline(&self, name: &str) -> Result<Vec<InlinePolicy>, IamError> {
        let iam = self.iam().await?;
        let names = iam
            .list_role_policies()
            .role_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        try_join_all(names.into_iter().map(|policy| {
            let iam = iam.clone();
            async move {
                let out = iam
                    .get_role_policy()
                    .role_name(name)
                    .policy_name(&policy)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok::<_, IamError>(InlinePolicy {
                    name: policy,
                    document: pretty_policy(out.policy_document()),
                })
            }
        }))
        .await
    }

    async fn role_instance_profiles(&self, name: &str) -> Result<Vec<String>, IamError> {
        let profiles = self
            .iam()
            .await?
            .list_instance_profiles_for_role()
            .role_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(profiles
            .iter()
            .map(|p| p.instance_profile_name().to_owned())
            .collect())
    }

    async fn create_role(
        &self,
        name: &str,
        trust_policy: &str,
        description: Option<&str>,
    ) -> Result<(), IamError> {
        self.iam()
            .await?
            .create_role()
            .role_name(name)
            .assume_role_policy_document(trust_policy)
            .set_description(description.map(str::to_owned))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_role(&self, name: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_role()
            .role_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn attach_role_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .attach_role_policy()
            .role_name(name)
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn detach_role_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .detach_role_policy()
            .role_name(name)
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_role_inline(&self, name: &str, policy: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_role_policy()
            .role_name(name)
            .policy_name(policy)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn remove_role_from_profile(&self, name: &str, profile: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .remove_role_from_instance_profile()
            .role_name(name)
            .instance_profile_name(profile)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn list_policies(&self, scope: PolicyScope) -> Result<Vec<Policy>, IamError> {
        let scope = match scope {
            PolicyScope::Local => PolicyScopeType::Local,
            PolicyScope::Aws => PolicyScopeType::Aws,
        };
        let policies = self
            .iam()
            .await?
            .list_policies()
            .scope(scope)
            .max_items(1000)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(policies.iter().map(to_policy).collect())
    }

    async fn get_policy(&self, arn: &str) -> Result<Policy, IamError> {
        let out = self
            .iam()
            .await?
            .get_policy()
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        out.policy()
            .map(to_policy)
            .ok_or_else(|| IamError::NotFound("The policy does not exist".into()))
    }

    async fn policy_document(&self, arn: &str, version_id: &str) -> Result<String, IamError> {
        let out = self
            .iam()
            .await?
            .get_policy_version()
            .policy_arn(arn)
            .version_id(version_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(pretty_policy(
            out.policy_version()
                .and_then(|v| v.document())
                .unwrap_or_default(),
        ))
    }

    async fn policy_entities(&self, arn: &str) -> Result<PolicyEntities, IamError> {
        let out = self
            .iam()
            .await?
            .list_entities_for_policy()
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(PolicyEntities {
            users: out
                .policy_users()
                .iter()
                .filter_map(|u| u.user_name().map(str::to_owned))
                .collect(),
            roles: out
                .policy_roles()
                .iter()
                .filter_map(|r| r.role_name().map(str::to_owned))
                .collect(),
            groups: out
                .policy_groups()
                .iter()
                .filter_map(|g| g.group_name().map(str::to_owned))
                .collect(),
        })
    }

    async fn policy_versions(&self, arn: &str) -> Result<Vec<PolicyVersion>, IamError> {
        let versions = self
            .iam()
            .await?
            .list_policy_versions()
            .policy_arn(arn)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(versions
            .iter()
            .map(|v| PolicyVersion {
                id: v.version_id().unwrap_or_default().to_owned(),
                is_default: v.is_default_version(),
                created_at: v.create_date().and_then(iso),
            })
            .collect())
    }

    async fn delete_policy_version(&self, arn: &str, version_id: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_policy_version()
            .policy_arn(arn)
            .version_id(version_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn detach_group_policy(&self, group: &str, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .detach_group_policy()
            .group_name(group)
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_policy(
        &self,
        name: &str,
        document: &str,
        description: Option<&str>,
    ) -> Result<String, IamError> {
        let out = self
            .iam()
            .await?
            .create_policy()
            .policy_name(name)
            .policy_document(document)
            .set_description(description.map(str::to_owned))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .policy()
            .and_then(|p| p.arn())
            .unwrap_or_default()
            .to_owned())
    }

    async fn delete_policy(&self, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_policy()
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn create_policy_version(&self, arn: &str, document: &str) -> Result<String, IamError> {
        let out = self
            .iam()
            .await?
            .create_policy_version()
            .policy_arn(arn)
            .policy_document(document)
            .set_as_default(true)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(out
            .policy_version()
            .and_then(|v| v.version_id())
            .unwrap_or_default()
            .to_owned())
    }

    async fn set_default_version(&self, arn: &str, version_id: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .set_default_policy_version()
            .policy_arn(arn)
            .version_id(version_id)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn simulate(
        &self,
        principal_arn: &str,
        actions: &[String],
        resources: &[String],
    ) -> Result<Vec<SimulationResult>, IamError> {
        let resources = Some(resources.to_vec()).filter(|r| !r.is_empty());
        let results = self
            .iam()
            .await?
            .simulate_principal_policy()
            .policy_source_arn(principal_arn)
            .set_action_names(Some(actions.to_vec()))
            .set_resource_arns(resources)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(results
            .iter()
            .map(|r| SimulationResult {
                action: r.eval_action_name().to_owned(),
                resource: r.eval_resource_name().unwrap_or("*").to_owned(),
                decision: r.eval_decision().as_str().to_owned(),
                matched: r
                    .matched_statements()
                    .iter()
                    .filter_map(|m| m.source_policy_id().map(str::to_owned))
                    .collect(),
            })
            .collect())
    }

    async fn list_groups(&self) -> Result<Vec<Group>, IamError> {
        let groups = self
            .iam()
            .await?
            .list_groups()
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(groups.iter().map(to_group).collect())
    }

    async fn get_group(&self, name: &str) -> Result<(Group, Vec<String>), IamError> {
        let iam = self.iam().await?;
        let mut members = Vec::new();
        let mut marker: Option<String> = None;
        loop {
            let page = iam
                .get_group()
                .group_name(name)
                .set_marker(marker)
                .send()
                .await
                .map_err(aws_failure)?;
            members.extend(page.users().iter().map(|u| u.user_name().to_owned()));
            marker = page.marker().map(str::to_owned);
            if !page.is_truncated() || marker.is_none() {
                let group = page
                    .group()
                    .map(to_group)
                    .ok_or_else(|| IamError::NotFound(format!("Group {name} does not exist")))?;
                return Ok((group, members));
            }
        }
    }

    async fn group_attached(&self, name: &str) -> Result<Vec<AttachedPolicy>, IamError> {
        let items = self
            .iam()
            .await?
            .list_attached_group_policies()
            .group_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        Ok(items.iter().map(to_attached).collect())
    }

    async fn group_inline(&self, name: &str) -> Result<Vec<InlinePolicy>, IamError> {
        let iam = self.iam().await?;
        let names = iam
            .list_group_policies()
            .group_name(name)
            .into_paginator()
            .items()
            .send()
            .collect::<Result<Vec<_>, _>>()
            .await
            .map_err(aws_failure)?;
        try_join_all(names.into_iter().map(|policy| {
            let iam = iam.clone();
            async move {
                let out = iam
                    .get_group_policy()
                    .group_name(name)
                    .policy_name(&policy)
                    .send()
                    .await
                    .map_err(aws_failure)?;
                Ok::<_, IamError>(InlinePolicy {
                    name: policy,
                    document: pretty_policy(out.policy_document()),
                })
            }
        }))
        .await
    }

    async fn create_group(&self, name: &str, path: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .create_group()
            .group_name(name)
            .path(path)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn delete_group(&self, name: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_group()
            .group_name(name)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn add_user_to_group(&self, name: &str, group: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .add_user_to_group()
            .user_name(name)
            .group_name(group)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn attach_group_policy(&self, group: &str, arn: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .attach_group_policy()
            .group_name(group)
            .policy_arn(arn)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }

    async fn put_inline(
        &self,
        kind: IdentityKind,
        name: &str,
        policy: &str,
        document: &str,
    ) -> Result<(), IamError> {
        let iam = self.iam().await?;
        match kind {
            IdentityKind::User => {
                iam.put_user_policy()
                    .user_name(name)
                    .policy_name(policy)
                    .policy_document(document)
                    .send()
                    .await
                    .map_err(aws_failure)?;
            }
            IdentityKind::Role => {
                iam.put_role_policy()
                    .role_name(name)
                    .policy_name(policy)
                    .policy_document(document)
                    .send()
                    .await
                    .map_err(aws_failure)?;
            }
            IdentityKind::Group => {
                iam.put_group_policy()
                    .group_name(name)
                    .policy_name(policy)
                    .policy_document(document)
                    .send()
                    .await
                    .map_err(aws_failure)?;
            }
        }
        Ok(())
    }

    async fn delete_group_inline(&self, name: &str, policy: &str) -> Result<(), IamError> {
        self.iam()
            .await?
            .delete_group_policy()
            .group_name(name)
            .policy_name(policy)
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(())
    }
}
