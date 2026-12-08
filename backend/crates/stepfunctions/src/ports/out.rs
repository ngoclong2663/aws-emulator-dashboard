use async_trait::async_trait;

use crate::{
    domain::{
        Diagnostic, ExecutionRecord, ExecutionSummary, HistoryEvent, LoggingInput, MachineAlias,
        MachineRecord, MachineSummary, MachineVersion, SyncRecord, Tag, TestStateRecord,
    },
    error::StatesError,
};

pub type R<T> = Result<T, StatesError>;

/// Step Functions. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait StatesStore: Send + Sync + 'static {
    /// Every state machine (up to 5,000), in AWS's order.
    async fn machines(&self) -> R<Vec<MachineSummary>>;
    async fn machine(&self, arn: &str) -> R<MachineRecord>;
    /// The newest 50 executions of a Standard state machine.
    async fn executions(&self, arn: &str) -> R<Vec<ExecutionSummary>>;
    async fn versions(&self, arn: &str) -> R<Vec<MachineVersion>>;
    /// The ARNs of up to 50 aliases.
    async fn aliases(&self, arn: &str) -> R<Vec<String>>;
    async fn alias(&self, arn: &str) -> R<MachineAlias>;
    async fn tags(&self, arn: &str) -> R<Vec<Tag>>;

    async fn execution(&self, arn: &str) -> R<ExecutionRecord>;
    /// One page of up to 1,000 events, with their data, and the next page's token.
    async fn history(
        &self,
        arn: &str,
        token: Option<String>,
    ) -> R<(Vec<HistoryEvent>, Option<String>)>;
    /// The definition and role the execution ran with.
    async fn machine_for_execution(&self, arn: &str) -> R<(Option<String>, Option<String>)>;

    /// The new execution's ARN.
    async fn start(&self, arn: &str, input: &str, name: Option<&str>) -> R<Option<String>>;
    async fn start_sync(&self, arn: &str, input: &str, name: Option<&str>) -> R<SyncRecord>;
    async fn stop(&self, arn: &str, error: Option<&str>, cause: Option<&str>) -> R<()>;
    async fn redrive(&self, arn: &str) -> R<()>;
    async fn send_success(&self, token: &str, output: &str) -> R<()>;
    async fn send_failure(&self, token: &str, error: Option<&str>, cause: Option<&str>) -> R<()>;
    async fn test_state(&self, definition: &str, input: &str, role_arn: &str)
    -> R<TestStateRecord>;

    /// ValidateStateMachineDefinition: its result ("OK" or "FAIL") and diagnostics.
    async fn validate(&self, definition: &str, kind: &str) -> R<(String, Vec<Diagnostic>)>;
    /// The new state machine's ARN.
    async fn create(
        &self,
        name: &str,
        kind: &str,
        definition: &str,
        role_arn: &str,
        logging: &LoggingInput,
    ) -> R<Option<String>>;
    async fn update(
        &self,
        arn: &str,
        definition: &str,
        role_arn: &str,
        logging: &LoggingInput,
    ) -> R<()>;
    async fn delete(&self, arn: &str) -> R<()>;
}

/// The state machine's role, in IAM.
#[async_trait]
pub trait RoleStore: Send + Sync + 'static {
    /// Whether the role exists (GetRole): false on NoSuchEntity, an error otherwise.
    async fn exists(&self, name: &str) -> R<bool>;
    /// The policy simulator's decision for each action on one resource, by action name.
    async fn simulate(
        &self,
        role_arn: &str,
        actions: &[String],
        resource: &str,
    ) -> R<Vec<(String, String)>>;
}

/// CloudWatch Logs.
#[async_trait]
pub trait LogStore: Send + Sync + 'static {
    /// FilterLogEvents: the messages of one page, oldest first.
    async fn messages(
        &self,
        group: &str,
        start_ms: i64,
        end_ms: Option<i64>,
        limit: i32,
    ) -> R<Vec<String>>;
}
