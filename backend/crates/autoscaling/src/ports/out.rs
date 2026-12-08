use async_trait::async_trait;
use cloudwatch::domain::{Alarm, AlarmMetric};

use crate::{
    domain::{
        ActivityRecord, CompleteHookInput, ExecuteInput, Group, GroupInput, Hook, HookInput,
        PolicyInput, PolicyRecord, Refresh, RefreshInput, ScheduledAction, ScheduledInput,
        StandbyInput, WarmPool,
    },
    error::AutoScalingError,
};

type R<T> = Result<T, AutoScalingError>;

/// What the module needs from Auto Scaling (and EC2 for a group's VPC). Lists come in the order
/// AWS sends them; groups are mapped (instances, zones, subnets, tags... sorted).
#[async_trait]
pub trait ScalingStore: Send + Sync + 'static {
    /// Every page of DescribeAutoScalingGroups.
    async fn groups(&self) -> R<Vec<Group>>;
    /// None: no group by this name.
    async fn group(&self, name: &str) -> R<Option<Group>>;
    /// Every page of DescribePolicies for the group.
    async fn policies(&self, group: &str) -> R<Vec<PolicyRecord>>;
    async fn scheduled(&self, group: &str) -> R<Vec<ScheduledAction>>;
    async fn hooks(&self, group: &str) -> R<Vec<Hook>>;
    async fn warm_pool(&self, group: &str) -> R<Option<WarmPool>>;
    /// The latest `max`.
    async fn refreshes(&self, group: &str, max: i32) -> R<Vec<Refresh>>;
    /// The latest `max`, newest first.
    async fn activities(&self, group: &str, max: i32) -> R<Vec<ActivityRecord>>;
    /// The VPC of the first subnet; None when the subnets are gone.
    async fn vpc_of(&self, subnet_ids: &[String]) -> R<Option<String>>;

    async fn create_group(&self, input: &GroupInput) -> R<()>;
    async fn update_group(&self, input: &GroupInput) -> R<()>;
    async fn attach_target_groups(&self, group: &str, arns: &[String]) -> R<()>;
    async fn detach_target_groups(&self, group: &str, arns: &[String]) -> R<()>;
    async fn delete_group(&self, name: &str, force: bool) -> R<()>;
    async fn set_capacity(&self, name: &str, desired: i32) -> R<()>;
    async fn set_processes(&self, name: &str, processes: &[String], suspend: bool) -> R<()>;
    /// The refresh's ID.
    async fn start_refresh(&self, input: &RefreshInput) -> R<String>;
    async fn cancel_refresh(&self, name: &str) -> R<String>;
    async fn set_health(&self, instance_id: &str, healthy: bool) -> R<()>;
    async fn terminate(&self, instance_id: &str, decrement: bool) -> R<()>;
    async fn standby(&self, input: &StandbyInput) -> R<()>;
    async fn execute_policy(&self, input: &ExecuteInput) -> R<()>;
    /// The policy's ARN.
    async fn put_policy(&self, input: &PolicyInput) -> R<String>;
    async fn delete_policy(&self, group: &str, name: &str) -> R<()>;
    async fn put_scheduled(&self, input: &ScheduledInput) -> R<()>;
    async fn delete_scheduled(&self, group: &str, name: &str) -> R<()>;
    async fn put_hook(&self, input: &HookInput) -> R<()>;
    async fn delete_hook(&self, group: &str, name: &str) -> R<()>;
    async fn complete_hook(&self, input: &CompleteHookInput) -> R<()>;
}

/// The CloudWatch alarms that may run policies, and whether their metrics have data.
#[async_trait]
pub trait AlarmSource: Send + Sync + 'static {
    /// Every metric and composite alarm, by name.
    async fn alarms(&self) -> R<Vec<Alarm>>;
    /// Whether ListMetrics finds the metric with exactly its dimensions.
    async fn has_data(&self, metric: &AlarmMetric) -> R<bool>;
}
