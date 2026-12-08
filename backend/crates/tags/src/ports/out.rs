use std::{
    collections::{BTreeSet, HashMap, HashSet},
    sync::Arc,
};

use async_trait::async_trait;

use crate::{
    domain::{
        CostProblem, Extra, Found, TaggedResource, Wiring,
        cost::{CostFact, Price, PriceKey, SavedPrices},
        design::DesignFact,
    },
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
    /// It leaves out Auto Scaling groups, CloudFront distributions, Route 53 hosted zones and
    /// HTTP APIs too, which have tags (measured): read from each service.
    async fn groups(&self) -> R<Vec<Found>>;
    async fn distributions(&self) -> R<Vec<Found>>;
    async fn zones(&self) -> R<Vec<Found>>;
    async fn apis(&self) -> R<Vec<Found>>;
    /// And Cognito's user pools and identity pools (measured).
    async fn cognito_pools(&self) -> R<Vec<Found>>;
    /// And CloudTrail's trails, whose tags only CloudTrail reads.
    async fn trails(&self) -> R<Vec<Found>>;
    /// And EFS file systems and Kinesis streams (measured).
    async fn file_systems(&self) -> R<Vec<Found>>;
    async fn streams(&self) -> R<Vec<Found>>;
    /// The IDs of the NAT gateways deleted or being deleted: EC2 lists a deleted one, with its
    /// tags, for about an hour (measured).
    async fn gone_nat_gateways(&self) -> R<HashSet<String>>;
    /// Of these KMS key ARNs, those waiting to be deleted: the tagging API lists a destroyed key,
    /// with its tags, for the days it waits (measured).
    async fn gone_keys(&self, arns: &[String]) -> R<HashSet<String>>;
    /// For these `service:type` kinds, by resource ID: the VPC, and a security group's name.
    async fn extras(&self, kinds: &BTreeSet<String>) -> R<HashMap<String, Extra>>;
    /// Where these resources sit and how they link, as the services say: only their kinds are read.
    async fn wiring(&self, resources: &[TaggedResource]) -> R<Wiring>;
    /// What each of these resources is, as far as its price goes, by ARN: only their kinds are read.
    async fn cost_facts(&self, resources: &[TaggedResource]) -> R<HashMap<String, CostFact>>;
    /// What each of these resources is for the architecture designer, by ARN: only their kinds are read.
    async fn design_facts(&self, resources: &[TaggedResource]) -> R<HashMap<String, DesignFact>>;
}

/// AWS's public prices saved by `make prices` in prices/<region>.json: no credentials needed.
#[async_trait]
pub trait SavedPriceFiles: Send + Sync + 'static {
    /// The region's saved file, or None when there is none.
    async fn saved(&self, region: &str) -> Option<Arc<SavedPrices>>;
}

/// AWS's real Price List API, with the user's own AWS credentials: never the emulator.
#[async_trait]
pub trait PriceList: Send + Sync + 'static {
    /// None when credentials are found. Nothing is sent to AWS.
    async fn credentials_problem(&self) -> Option<CostProblem>;
    /// AWS's price for each key, by its ID (None: AWS has no such product).
    async fn prices(
        &self,
        keys: &[PriceKey],
    ) -> Result<HashMap<String, Option<Price>>, CostProblem>;
}
