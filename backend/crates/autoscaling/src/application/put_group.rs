use super::AutoScalingUseCases;
use crate::{domain::GroupInput, error::AutoScalingError};

impl AutoScalingUseCases {
    /// Create a group, or change one. Target groups are attached and detached to match.
    #[tracing::instrument(skip(self))]
    pub async fn put_group(&self, input: &GroupInput) -> Result<(), AutoScalingError> {
        if input.create {
            return self.store.create_group(input).await;
        }
        let current = self.group_named(&input.name).await?;
        self.store.update_group(input).await?;
        let mut attach: Vec<String> = Vec::new();
        for arn in &input.target_group_arns {
            if !current.target_group_arns.contains(arn) && !attach.contains(arn) {
                attach.push(arn.clone());
            }
        }
        let detach: Vec<String> = current
            .target_group_arns
            .iter()
            .filter(|a| !input.target_group_arns.contains(a))
            .cloned()
            .collect();
        if !attach.is_empty() {
            self.store
                .attach_target_groups(&input.name, &attach)
                .await?;
        }
        if !detach.is_empty() {
            self.store
                .detach_target_groups(&input.name, &detach)
                .await?;
        }
        Ok(())
    }
}
