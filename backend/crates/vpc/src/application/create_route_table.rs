use super::{VpcUseCases, check_id};
use crate::error::VpcError;

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_route_table(&self, vpc: &str, name: &str) -> Result<String, VpcError> {
        check_id("id", "vpc", vpc)?;
        self.store.create_route_table(vpc, name).await
    }
}
