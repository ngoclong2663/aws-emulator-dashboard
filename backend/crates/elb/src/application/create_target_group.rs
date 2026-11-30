use super::ElbUseCases;
use crate::{
    domain::{NewTargetGroup, checks},
    error::ElbError,
};

impl ElbUseCases {
    /// The emulator takes any VPC ID and returns an identical group as if it were new, so both are
    /// checked first.
    #[tracing::instrument(skip(self))]
    pub async fn create_target_group(&self, new: &NewTargetGroup) -> Result<String, ElbError> {
        checks::target_group(new)?;
        if !self.store.vpc_exists(&new.vpc_id).await? {
            return Err(ElbError::field("vpcId", "The VPC does not exist"));
        }
        let existing = self.store.target_groups().await?;
        if existing.iter().any(|g| g.name == new.name) {
            return Err(ElbError::conflict(
                "TARGET_GROUP_ALREADY_EXISTS",
                "A target group with this name already exists",
            ));
        }
        self.store.create_target_group(new).await
    }
}
