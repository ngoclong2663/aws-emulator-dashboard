use std::collections::HashMap;

use async_trait::async_trait;

use crate::{
    domain::{
        Change, EmulatorAnswer, NewHealthCheck, RawBalancer, RawDistribution, RawHealthCheck,
        RawObservation, RawRecord, RawZone, Tag, ZoneInfo,
    },
    error::Route53Error,
};

type R<T> = Result<T, Route53Error>;

/// What the module needs from Route 53, and from the services an alias can name. Lists are in
/// the order the services send them.
#[async_trait]
pub trait ZoneStore: Send + Sync + 'static {
    async fn zones(&self) -> R<Vec<RawZone>>;
    /// None: Route 53 answered without a zone.
    async fn zone(&self, id: &str) -> R<Option<ZoneInfo>>;
    /// Every record, page by page.
    async fn records(&self, zone_id: &str) -> R<Vec<RawRecord>>;
    async fn zone_tags(&self, zone_id: &str) -> R<Vec<Tag>>;
    /// Empty when CloudFront can't be read (the same for load balancers).
    async fn distributions(&self) -> Vec<RawDistribution>;
    async fn balancers(&self) -> Vec<RawBalancer>;
    async fn test_dns(&self, zone_id: &str, name: &str, kind: &str) -> R<EmulatorAnswer>;
    async fn health_checks(&self) -> R<Vec<RawHealthCheck>>;
    /// None: Route 53 answered without a health check.
    async fn health_check(&self, id: &str) -> R<Option<RawHealthCheck>>;
    /// Empty when they can't be read.
    async fn observations(&self, id: &str) -> Vec<RawObservation>;
    /// Each check's tags, ten at a time; a batch that can't be read is left out.
    async fn health_tags(&self, ids: &[String]) -> HashMap<String, Vec<Tag>>;
    /// The latest `HealthCheckStatus` of the last hour; None when there is none.
    async fn health_metric(&self, id: &str) -> Option<f64>;
    /// One batch; the change's status.
    async fn change(&self, zone_id: &str, changes: &[Change]) -> R<String>;
    /// The new check's ID.
    async fn create_health_check(&self, config: &NewHealthCheck) -> R<String>;
    async fn name_health_check(&self, id: &str, name: &str) -> R<()>;
    async fn delete_health_check(&self, id: &str) -> R<()>;
}
