use super::{ElbUseCases, check_vpc};
use crate::{domain::LoadBalancer, error::ElbError};

impl ElbUseCases {
    /// The API has no VPC filter, so every load balancer is read.
    #[tracing::instrument(skip(self))]
    pub async fn list_load_balancers(&self, vpc: &str) -> Result<Vec<LoadBalancer>, ElbError> {
        check_vpc(vpc)?;
        let mut found = self.store.load_balancers().await?;
        found.retain(|l| vpc.is_empty() || l.vpc_id == vpc);
        found.sort_by(|a, b| (&a.name, &a.arn).cmp(&(&b.name, &b.arn)));
        for l in &mut found {
            l.tidy();
        }
        Ok(found)
    }
}
