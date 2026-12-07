use std::time::{Duration, Instant};

use super::{LogsUseCases, now_ms};
use crate::{
    domain::{
        InsightsInput, InsightsResult,
        rules::{INSIGHTS_POLL_MS, INSIGHTS_WAIT_MS, ended, table},
    },
    error::LogsError,
};

impl LogsUseCases {
    /// Runs a Logs Insights query, waiting a few seconds for it to finish.
    #[tracing::instrument(skip(self))]
    pub async fn insights(&self, input: &InsightsInput) -> Result<InsightsResult, LogsError> {
        let end = now_ms().div_euclid(1000);
        let query_id = self
            .store
            .start_query(
                &input.groups,
                &input.query,
                end - input.minutes * 60,
                end + 60,
            )
            .await?;
        let deadline = Instant::now() + Duration::from_millis(INSIGHTS_WAIT_MS);
        loop {
            let out = self.store.query_results(&query_id).await?;
            if let Some(message) = ended(&out.status) {
                return Err(LogsError::QueryEnded {
                    message: message.to_owned(),
                    query_id,
                });
            }
            if out.status == "Complete" {
                let (fields, rows) = table(&out.results);
                return Ok(InsightsResult {
                    query_id,
                    status: out.status,
                    fields,
                    rows,
                    matched: out.matched,
                    scanned: out.scanned,
                });
            }
            if Instant::now() > deadline {
                return Err(LogsError::QueryRunning { query_id });
            }
            tokio::time::sleep(Duration::from_millis(INSIGHTS_POLL_MS)).await;
        }
    }
}
