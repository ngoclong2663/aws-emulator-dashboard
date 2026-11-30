use futures_util::future::try_join_all;

use super::IamUseCases;
use crate::{
    domain::{
        Group, GroupDetails,
        rules::{validate_name, validate_path},
    },
    error::IamError,
};

impl IamUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn list_groups(&self) -> Result<Vec<Group>, IamError> {
        let mut groups = self.store.list_groups().await?;
        groups.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(groups)
    }

    #[tracing::instrument(skip(self))]
    pub async fn get_group(&self, name: &str) -> Result<GroupDetails, IamError> {
        let (group, mut members) = self.store.get_group(name).await?;
        let (attached, inline) = tokio::try_join!(
            self.store.group_attached(name),
            self.store.group_inline(name)
        )?;
        members.sort();
        Ok(GroupDetails {
            group,
            members,
            attached,
            inline,
        })
    }

    #[tracing::instrument(skip(self))]
    pub async fn create_group(&self, name: &str, path: &str) -> Result<(), IamError> {
        let field = |field: &'static str| move |message| IamError::InvalidField { field, message };
        validate_name(name, "group name", 128).map_err(field("name"))?;
        validate_path(path).map_err(field("path"))?;
        self.store.create_group(name, path).await
    }

    /// IAM refuses DeleteGroup while anything is in it, so members and policies go first.
    #[tracing::instrument(skip(self))]
    pub async fn delete_group(&self, name: &str) -> Result<(), IamError> {
        let group = self.get_group(name).await?;
        let s = &self.store;
        try_join_all(
            group
                .members
                .iter()
                .map(|u| s.remove_user_from_group(u, name)),
        )
        .await?;
        try_join_all(
            group
                .attached
                .iter()
                .map(|p| s.detach_group_policy(name, &p.arn)),
        )
        .await?;
        try_join_all(
            group
                .inline
                .iter()
                .map(|p| s.delete_group_inline(name, &p.name)),
        )
        .await?;
        s.delete_group(name).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn add_member(&self, group: &str, user: &str) -> Result<(), IamError> {
        check_user(user)?;
        self.store.add_user_to_group(user, group).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn remove_member(&self, group: &str, user: &str) -> Result<(), IamError> {
        check_user(user)?;
        self.store.remove_user_from_group(user, group).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn attach_group_policies(&self, name: &str, arns: &[String]) -> Result<(), IamError> {
        for arn in arns {
            self.store.attach_group_policy(name, arn).await?;
        }
        Ok(())
    }

    #[tracing::instrument(skip(self))]
    pub async fn detach_group_policy(&self, name: &str, arn: &str) -> Result<(), IamError> {
        self.store.detach_group_policy(name, arn).await
    }
}

fn check_user(user: &str) -> Result<(), IamError> {
    validate_name(user, "user name", 64).map_err(|message| IamError::InvalidField {
        field: "userName",
        message,
    })
}
