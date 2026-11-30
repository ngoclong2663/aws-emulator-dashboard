use super::{VpcUseCases, check_id};
use crate::{domain::Direction, error::VpcError};

/// Single resources. EC2 refuses the ones still in use (DependencyViolation).
impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn delete_subnet(&self, id: &str) -> Result<(), VpcError> {
        check_id("id", "subnet", id)?;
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
