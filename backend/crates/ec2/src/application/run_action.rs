use super::Ec2UseCases;
use crate::{
    domain::{Action, StateChange, rules},
    error::Ec2Error,
};

impl Ec2UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn run_action(
        &self,
        action: Action,
        ids: &[String],
    ) -> Result<Vec<StateChange>, Ec2Error> {
        if ids.iter().any(|id| !rules::is_id("i", id)) {
            return Err(Ec2Error::field("ids", "Not an instance ID"));
        }
        let mut changes = self.store.act(action, ids).await?;
        changes.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(changes)
    }
}
