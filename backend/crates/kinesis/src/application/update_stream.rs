use super::KinesisUseCases;
use crate::{domain::StreamUpdate, error::KinesisError};

impl KinesisUseCases {
    /// Retention first, then shards (provisioned streams only), each only when it changes:
    /// resharding leaves the stream UPDATING for a few seconds, and Kinesis refuses a retention
    /// change until then (measured).
    #[tracing::instrument(skip(self, u), fields(stream = %u.name))]
    pub async fn update_stream(&self, u: &StreamUpdate) -> Result<(), KinesisError> {
        let work = async {
            let s = self.store.summary(&u.name).await?.stream;
            if let Some(hours) = u.retention_hours.filter(|h| *h != s.retention_hours) {
                let increase = hours > s.retention_hours;
                self.store.set_retention(&u.name, hours, increase).await?;
            }
            if let Some(shards) = u.shards.filter(|n| *n != s.open_shards) {
                if s.mode == "on-demand" {
                    return Err(KinesisError::OnDemand);
                }
                self.store.set_shard_count(&u.name, shards).await?;
            }
            Ok(())
        };
        work.await
            .map_err(|e: KinesisError| e.about("AWS_VALIDATION_ERROR"))
    }
}
