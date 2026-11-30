use super::{Ec2UseCases, check_instance_id};
use crate::{domain::rules, error::Ec2Error};

impl Ec2UseCases {
    /// The emulator also accepts a type of another architecture (measured), which AWS refuses.
    #[tracing::instrument(skip(self))]
    pub async fn change_type(&self, id: &str, instance_type: &str) -> Result<(), Ec2Error> {
        check_instance_id(id)?;
        if !rules::is_type_name(instance_type) {
            return Err(Ec2Error::field("instanceType", "Choose an instance type"));
        }
        let instance = self.store.instance(id).await?;
        let supported = self.architectures_of(instance_type).await?;
        rules::check_architecture(&supported, &instance.architecture, "the instance")?;
        self.store.set_type(id, instance_type).await
    }
}
