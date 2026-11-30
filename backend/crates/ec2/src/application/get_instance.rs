use super::{Ec2UseCases, check_instance_id};
use crate::{domain::InstanceDetails, error::Ec2Error};

impl Ec2UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_instance(&self, id: &str) -> Result<InstanceDetails, Ec2Error> {
        check_instance_id(id)?;
        let instance = self.store.instance(id).await?;
        let (checks, mut volumes) =
            tokio::try_join!(self.store.status(id), self.store.volumes(id))?;
        // Attributes can't be read once an instance is terminated.
        let (user_data, termination_protection) = if instance.state == "terminated" {
            (None, false)
        } else {
            tokio::try_join!(
                self.store.user_data(id),
                self.store.termination_protection(id)
            )?
        };
        volumes.sort_by(|a, b| a.device.cmp(&b.device));
        Ok(InstanceDetails {
            instance,
            system_status: checks.system,
            instance_status: checks.instance,
            termination_protection,
            user_data,
            volumes,
        })
    }
}
