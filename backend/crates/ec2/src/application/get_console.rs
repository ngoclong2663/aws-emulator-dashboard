use super::{Ec2UseCases, check_instance_id};
use crate::error::Ec2Error;

impl Ec2UseCases {
    /// The emulator writes this log itself: nothing boots.
    #[tracing::instrument(skip(self))]
    pub async fn get_console(&self, id: &str) -> Result<String, Ec2Error> {
        check_instance_id(id)?;
        self.store.console(id).await
    }
}
