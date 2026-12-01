use async_trait::async_trait;

use crate::{
    domain::{
        Action, Changes, ClusterInfo, Event, InstanceInfo, Kind, LogFile, NewInstance, Parameter,
        ParameterGroup, Restore, SecurityGroup, Snapshot, SubnetGroup,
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

    /// Oldest first.
    async fn versions(&self, engine: &str) -> R<Vec<String>>;
    /// Empty: the engine doesn't exist.
    async fn default_version(&self, engine: &str) -> R<String>;
    /// With duplicates, as AWS lists them per storage type.
    async fn classes(&self, engine: &str, version: &str) -> R<Vec<String>>;

    async fn default_vpc(&self) -> R<Option<String>>;
    async fn security_groups(&self, vpc: &str) -> R<Vec<SecurityGroup>>;

    async fn create_instance(&self, new: &NewInstance) -> R<()>;
    async fn modify_instance(&self, id: &str, changes: &Changes) -> R<()>;
    async fn run_action(&self, id: &str, action: Action) -> R<()>;
    /// An empty `final_snapshot` means none.
    async fn delete_instance(&self, id: &str, final_snapshot: &str) -> R<()>;
    async fn snapshot(&self, id: &str) -> R<Snapshot>;
    async fn create_snapshot(&self, database: &str, id: &str) -> R<()>;
    async fn delete_snapshot(&self, id: &str) -> R<()>;
    async fn restore(&self, restore: &Restore) -> R<()>;
}
