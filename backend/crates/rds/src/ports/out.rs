use async_trait::async_trait;

use crate::{
    domain::{
        ClusterInfo, Event, InstanceInfo, Kind, LogFile, Parameter, ParameterGroup, Snapshot,
        SubnetGroup,
    },
    error::RdsError,
};

type R<T> = Result<T, RdsError>;

/// What the module needs from RDS. Lists are unsorted.
#[async_trait]
pub trait DatabaseStore: Send + Sync + 'static {
    async fn instances(&self) -> R<Vec<InstanceInfo>>;
    async fn instance(&self, id: &str) -> R<InstanceInfo>;
    /// Aurora, and also DocumentDB and Neptune. Without their VPC and subnets.
    async fn clusters(&self) -> R<Vec<ClusterInfo>>;
    async fn cluster(&self, id: &str) -> R<ClusterInfo>;
    /// The last day's, as AWS returns them.
    async fn events(&self, id: &str, kind: Kind) -> R<Vec<Event>>;
    async fn logs(&self, id: &str) -> R<Vec<LogFile>>;
    async fn log(&self, id: &str, file: &str) -> R<String>;
    async fn snapshots(&self) -> R<Vec<Snapshot>>;
    async fn subnet_groups(&self) -> R<Vec<SubnetGroup>>;
    async fn parameter_groups(&self) -> R<Vec<ParameterGroup>>;
    async fn parameters(&self, group: &str) -> R<Vec<Parameter>>;
}
