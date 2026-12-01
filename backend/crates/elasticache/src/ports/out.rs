use async_trait::async_trait;

use crate::{
    domain::{
        Cache, CacheDetails, Kind, Parameter, ParameterGroup, Snapshot, SubnetGroup, User,
        UserGroup,
    },
    error::ElastiCacheError,
};

type R<T> = Result<T, ElastiCacheError>;

/// What the module needs from ElastiCache. Lists are unsorted.
#[async_trait]
pub trait CacheStore: Send + Sync + 'static {
    /// Nodes of replication groups are left out: they show inside their group.
    async fn caches(&self) -> R<Vec<Cache>>;
    /// Without `access`, which [`CacheStore::lets_in`] tells.
    async fn cache(&self, kind: Kind, id: &str) -> R<CacheDetails>;
    /// The emulator enforces security groups by the port asked for, whatever the source
    /// (measured).
    async fn lets_in(&self, groups: &[String]) -> R<bool>;
    async fn snapshots(&self) -> R<Vec<Snapshot>>;
    async fn subnet_groups(&self) -> R<Vec<SubnetGroup>>;
    async fn parameter_groups(&self) -> R<Vec<ParameterGroup>>;
    async fn parameters(&self, group: &str) -> R<Vec<Parameter>>;
    async fn users(&self) -> R<Vec<User>>;
    async fn user_groups(&self) -> R<Vec<UserGroup>>;
}
