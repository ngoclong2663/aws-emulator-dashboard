use std::collections::{BTreeSet, HashMap};

use async_trait::async_trait;

use crate::{
    domain::{Extra, Found, TaggedResource, Wiring},
    error::TagsError,
};

type R<T> = Result<T, TagsError>;

/// What the module needs from the emulator. Lists are unsorted, and may hold untagged resources.
#[async_trait]
pub trait TagStore: Send + Sync + 'static {
    /// The Resource Groups Tagging API: only resources with a tag.
    async fn tagged(&self) -> R<Vec<Found>>;
    /// The emulator's tagging API leaves out RDS, ElastiCache and IAM (measured): read from each.
    async fn databases(&self) -> R<Vec<Found>>;
    async fn caches(&self) -> R<Vec<Found>>;
    async fn roles(&self) -> R<Vec<Found>>;
    /// For these `service:type` kinds, by resource ID: the VPC, and a security group's name.
    async fn extras(&self, kinds: &BTreeSet<String>) -> R<HashMap<String, Extra>>;
    /// Where these resources sit and how they link, as the services say: only their kinds are read.
    async fn wiring(&self, resources: &[TaggedResource]) -> R<Wiring>;
}
