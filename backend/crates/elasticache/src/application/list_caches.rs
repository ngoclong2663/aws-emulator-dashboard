use super::{ElastiCacheUseCases, check};
use crate::{
    domain::{Cache, rules},
    error::ElastiCacheError,
};

impl ElastiCacheUseCases {
    /// An empty `vpc` means "any".
    #[tracing::instrument(skip(self))]
    pub async fn list_caches(&self, vpc: &str) -> Result<Vec<Cache>, ElastiCacheError> {
        let ok = vpc.is_empty() || rules::is_vpc_id(vpc);
        check(ok, "vpc", "Not a VPC ID")?;
        let mut found = self.store.caches().await?;
        found.retain(|c| vpc.is_empty() || c.vpc_id.as_deref() == Some(vpc));
        found.sort_by(|a, b| (&a.id, a.kind).cmp(&(&b.id, b.kind)));
        Ok(found)
    }
}
