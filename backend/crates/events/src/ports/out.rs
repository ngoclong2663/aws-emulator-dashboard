use async_trait::async_trait;

use crate::{
    domain::{Archive, Bus, Event, RawTarget, ResourcePolicy, Rule, ScheduleDetails},
    error::EventsError,
};

type R<T> = Result<T, EventsError>;

/// What the module needs from EventBridge, its Scheduler, CloudWatch and SQS. Lists are unsorted.
#[async_trait]
pub trait EventStore: Send + Sync + 'static {
    /// Without the number of rules.
    async fn buses(&self) -> R<Vec<Bus>>;
    async fn bus_arn(&self, bus: &str) -> R<String>;
    async fn rules(&self, bus: &str) -> R<Vec<Rule>>;
    /// With its role.
    async fn rule(&self, bus: &str, name: &str) -> R<(Rule, Option<String>)>;
    async fn targets(&self, bus: &str, rule: &str) -> R<Vec<RawTarget>>;
    /// The emulator counts failed deliveries per rule, and nothing else about a rule (measured).
    async fn failed_last_hour(&self, bus: &str, rule: &str) -> Option<i64>;
    async fn queue_policy(&self, queue: &str) -> R<ResourcePolicy>;
    async fn function_policy(&self, function: &str) -> R<ResourcePolicy>;
    async fn pattern_matches(&self, pattern: &str, event: &str) -> R<bool>;
    /// Returns the event's ID.
    async fn send(&self, event: &Event) -> R<String>;
    async fn archives(&self) -> R<Vec<Archive>>;
    /// Group and name of each, of one group or of all.
    async fn schedule_names(&self, group: Option<&str>) -> R<Vec<(String, String)>>;
    async fn schedule(&self, group: &str, name: &str) -> R<ScheduleDetails>;
}
