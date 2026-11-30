use super::{ElbUseCases, check_target_group};
use crate::{
    domain::{NewHealthCheck, checks},
    error::ElbError,
};

impl ElbUseCases {
    /// The rest of a target group can't change.
    #[tracing::instrument(skip(self))]
    pub async fn update_health_check(
        &self,
        arn: &str,
        new: &NewHealthCheck,
    ) -> Result<(), ElbError> {
        check_target_group(arn)?;
        checks::health_check(new)?;
        let group = self.store.target_group(arn).await?;
        checks::check_protocol(group.protocol.as_deref().unwrap_or(""), &new.protocol)?;
        self.store.update_health_check(arn, new).await
    }
}
