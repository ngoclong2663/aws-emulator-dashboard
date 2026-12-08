use super::AutoScalingUseCases;
use crate::{
    domain::{Group, trigger::js_cmp},
    error::AutoScalingError,
};

impl AutoScalingUseCases {
    /// Every group, by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_groups(&self) -> Result<Vec<Group>, AutoScalingError> {
        let mut groups = self.store.groups().await?;
        groups.sort_by(|a, b| js_cmp(&a.name, &b.name));
        Ok(groups)
    }
}
