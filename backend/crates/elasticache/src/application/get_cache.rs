use super::{ElastiCacheUseCases, check};
use crate::{
    domain::{CacheDetails, Kind, rules},
    error::ElastiCacheError,
};

impl ElastiCacheUseCases {
    #[tracing::instrument(skip(self))]
    pub async fn get_cache(&self, kind: Kind, id: &str) -> Result<CacheDetails, ElastiCacheError> {
        check(rules::is_cache_id(id), "id", "Not a cache identifier")?;
        let mut found = self.store.cache(kind, id).await?;
        found.subnet_ids.sort();
        found.security_group_ids.sort();
        found.user_group_ids.sort();
        found.shards.sort_by(|a, b| a.id.cmp(&b.id));
        for shard in &mut found.shards {
            shard.nodes.sort_by(|a, b| a.id.cmp(&b.id));
        }
        found.tags.sort_by(|a, b| a.key.cmp(&b.key));
        found.events.sort_by(|a, b| b.at.cmp(&a.at));
        if found.is_served() {
            // Without groups everyone gets in.
            let groups = &found.security_group_ids;
            let open = groups.is_empty() || self.store.lets_in(groups).await?;
            found.access = Some(open);
        }
        Ok(found)
    }
}
