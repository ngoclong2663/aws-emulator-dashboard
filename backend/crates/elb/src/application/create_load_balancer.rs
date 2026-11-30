use super::ElbUseCases;
use crate::{
    domain::{NewLoadBalancer, checks},
    error::ElbError,
};

impl ElbUseCases {
    /// With its first listener: if that fails, the load balancer goes too, so the form can simply
    /// be sent again.
    #[tracing::instrument(skip(self))]
    pub async fn create_load_balancer(&self, new: &NewLoadBalancer) -> Result<String, ElbError> {
        checks::load_balancer(new)?;
        // An identical one would be returned as if it were new.
        let existing = self.store.load_balancers().await?;
        if existing.iter().any(|l| l.name == new.name) {
            return Err(ElbError::conflict(
                "LOAD_BALANCER_ALREADY_EXISTS",
                "A load balancer with this name already exists",
            ));
        }
        let arn = self.store.create_load_balancer(new).await?;
        if let Err(err) = self.create_listener(&arn, new.port, &new.action).await {
            self.store.delete_load_balancer(&arn).await?;
            return Err(err);
        }
        Ok(arn)
    }
}
