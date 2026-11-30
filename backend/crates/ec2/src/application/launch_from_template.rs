use super::{Ec2UseCases, check_template_id};
use crate::{
    domain::{TemplateLaunch, rules},
    error::Ec2Error,
};

impl Ec2UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn launch_from_template(
        &self,
        launch: TemplateLaunch,
    ) -> Result<Vec<String>, Ec2Error> {
        check_template_id(&launch.template_id)?;
        if !launch.subnet_id.is_empty() {
            if !rules::is_id("subnet", &launch.subnet_id) {
                return Err(Ec2Error::field("subnetId", "Choose a subnet"));
            }
            self.require_subnet(&launch.subnet_id).await?;
        }
        let mut ids = self.store.run_template(&launch).await?;
        ids.sort();
        Ok(ids)
    }
}
