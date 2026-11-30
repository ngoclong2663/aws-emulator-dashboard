use serde_json::json;

use super::{VpcUseCases, check_id};
use crate::{
    domain::{BlockerKind, Direction, NetworkUser},
    error::VpcError,
};

fn refuse_if_used(what: &str, users: Vec<NetworkUser>) -> Result<(), VpcError> {
    if users.is_empty() {
        return Ok(());
    }
    let mut names: Vec<&str> = users.iter().map(|u| u.description.as_str()).collect();
    names.sort();
    let mut sorted: Vec<&NetworkUser> = users.iter().collect();
    sorted.sort_by(|a, b| a.id.cmp(&b.id));
    let blockers: Vec<_> = sorted
        .iter()
        .map(|u| json!({ "id": u.id, "kind": u.kind }))
        .collect();
    Err(VpcError::Conflict {
        code: "DEPENDENCY_VIOLATION",
        message: format!("{what} is used by {}", names.join(", ")),
        details: Some(json!({ "blockers": blockers })),
    })
}

/// Single resources. EC2 refuses the ones still in use (DependencyViolation).
impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_subnet(&self, id: &str) -> Result<(), VpcError> {
        check_id("id", "subnet", id)?;
        // A database can be in any subnet of its group, so all of them are kept.
        let mut users = self.store.network_users().await?;
        users.retain(|u| u.subnet_ids.iter().any(|s| s == id));
        refuse_if_used("The subnet", users)?;
        self.store.delete_subnet(id).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_route_table(&self, id: &str) -> Result<(), VpcError> {
        check_id("id", "rtb", id)?;
        self.store.delete_route_table(id).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_route(&self, table: &str, destination: &str) -> Result<(), VpcError> {
        check_id("id", "rtb", table)?;
        self.store.delete_route(table, destination).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_group(&self, id: &str) -> Result<(), VpcError> {
        check_id("id", "sg", id)?;
        let mut users = self.store.network_users().await?;
        for user in &mut users {
            if user.kind == BlockerKind::MountTarget {
                user.group_ids = self.store.mount_target_groups(&user.id).await?;
            }
        }
        users.retain(|u| u.group_ids.iter().any(|g| g == id));
        refuse_if_used("The security group", users)?;
        self.store.delete_group(id).await
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_rule(
        &self,
        group: &str,
        rule: &str,
        direction: Direction,
    ) -> Result<(), VpcError> {
        check_id("id", "sg", group)?;
        check_id("ruleId", "sgr", rule)?;
        self.store
            .delete_rule(group, rule, direction == Direction::Inbound)
            .await
    }
}
