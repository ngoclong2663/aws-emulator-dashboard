use super::{ElbUseCases, check, sorted};
use crate::{
    domain::{LoadBalancerDetails, rules},
    error::ElbError,
};

impl ElbUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_load_balancer(&self, arn: &str) -> Result<LoadBalancerDetails, ElbError> {
        check(
            rules::is_load_balancer_arn(arn),
            "arn",
            "Not a load balancer ARN",
        )?;
        let mut load_balancer = self.store.load_balancer(arn).await?;
        load_balancer.tidy();
        let (listeners, attributes, tags) = tokio::try_join!(
            self.listeners_of(arn),
            self.store.load_balancer_attributes(arn),
            self.store.tags(arn),
        )?;
        Ok(LoadBalancerDetails {
            load_balancer,
            deletion_protection: attributes
                .iter()
                .any(|a| a.key == "deletion_protection.enabled" && a.value == "true"),
            listeners,
            attributes: sorted(attributes),
            tags: sorted(tags),
        })
    }
}
