//! CloudWatch Logs use cases, all methods on [`LogsUseCases`].

use std::sync::Arc;

use crate::{domain::LogGroup, error::LogsError, ports::out::LogStore};

mod delete_metric_filter;
mod get_group;
mod insights;
mod list_groups;
mod put_metric_filter;
mod search;
mod set_retention;
mod stream_events;

#[derive(Clone)]
pub struct LogsUseCases {
    store: Arc<dyn LogStore>,
}

impl LogsUseCases {
    pub fn new(store: Arc<dyn LogStore>) -> Self {
        Self { store }
    }

    /// One log group by its exact name.
    async fn group_named(&self, name: &str) -> Result<LogGroup, LogsError> {
        self.store
            .groups(Some(name))
            .await?
            .into_iter()
            .find(|g| g.name == name)
            .ok_or(LogsError::GroupNotFound)
    }
}

/// Milliseconds since the Unix epoch.
fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}
