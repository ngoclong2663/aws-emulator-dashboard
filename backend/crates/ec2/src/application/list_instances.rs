use super::Ec2UseCases;
use crate::{domain::Instance, error::Ec2Error};

impl Ec2UseCases {
    /// Newest first. Terminated instances stay listed for a while, as on AWS.
    #[tracing::instrument(skip(self))]
    pub async fn list_instances(&self) -> Result<Vec<Instance>, Ec2Error> {
        let mut list = self.store.instances().await?;
        list.sort_by(|a, b| {
            b.launched_at
                .cmp(&a.launched_at)
                .then_with(|| a.id.cmp(&b.id))
        });
        Ok(list)
    }
}
