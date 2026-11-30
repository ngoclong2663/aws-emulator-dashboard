use super::{VpcUseCases, check_id};
use crate::{domain::rules, error::VpcError};

impl VpcUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn create_group(
        &self,
        vpc: &str,
        name: &str,
        description: &str,
    ) -> Result<String, VpcError> {
        check_id("id", "vpc", vpc)?;
        rules::validate_group_name(name).map_err(|m| VpcError::field("name", m))?;
        if description.is_empty() {
            return Err(VpcError::field("description", "Enter a description"));
        }
        self.store.create_group(vpc, name, description).await
    }
}
