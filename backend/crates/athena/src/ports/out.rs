use async_trait::async_trait;

pub use glue::ports::out::{Page, R};

use crate::domain::{
    NamedQueryRecord, QueryInput, QueryRecord, ResultRecord, WorkgroupInput, WorkgroupRecord,
};

/// Athena. Errors are the raw AWS failures: the use cases decide what each meant.
#[async_trait]
pub trait QueryStore: Send + Sync + 'static {
    /// StartQueryExecution: the query's ID.
    async fn start(&self, input: &QueryInput) -> R<Option<String>>;
    /// GetQueryExecution (None when Athena answers without one).
    async fn query(&self, id: &str) -> R<Option<QueryRecord>>;
    async fn results(&self, id: &str, max: i32, token: Option<String>) -> R<ResultRecord>;
    async fn stop(&self, id: &str) -> R<()>;
    /// One page of ListQueryExecutions (up to `max` IDs).
    async fn query_ids(
        &self,
        workgroup: Option<&str>,
        max: i32,
        token: Option<String>,
    ) -> R<Page<String>>;
    async fn queries(&self, ids: &[String]) -> R<Vec<QueryRecord>>;

    /// One page of ListWorkGroups: their names.
    async fn workgroup_names(&self, token: Option<String>) -> R<Page<String>>;
    /// GetWorkGroup (None when Athena answers without one).
    async fn workgroup(&self, name: &str) -> R<Option<WorkgroupRecord>>;
    async fn create_workgroup(&self, input: &WorkgroupInput) -> R<()>;
    async fn update_workgroup(&self, input: &WorkgroupInput) -> R<()>;
    /// DeleteWorkGroup, with its saved queries and history.
    async fn delete_workgroup(&self, name: &str) -> R<()>;

    /// One page of ListNamedQueries of a workgroup.
    async fn named_query_ids(&self, workgroup: &str, token: Option<String>) -> R<Page<String>>;
    async fn named_queries(&self, ids: &[String]) -> R<Vec<NamedQueryRecord>>;
    /// CreateNamedQuery: its ID.
    async fn create_named_query(
        &self,
        name: &str,
        description: Option<&str>,
        database: &str,
        sql: &str,
        workgroup: &str,
    ) -> R<Option<String>>;
    async fn delete_named_query(&self, id: &str) -> R<()>;
}
