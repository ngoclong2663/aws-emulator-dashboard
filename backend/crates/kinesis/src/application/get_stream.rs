use super::KinesisUseCases;
use crate::{domain::StreamDetails, error::KinesisError};

impl KinesisUseCases {
    /// With its shards (open and closed, by ID), consumers, Lambda mappings and tags.
    #[tracing::instrument(skip(self))]
    pub async fn get_stream(&self, name: &str) -> Result<StreamDetails, KinesisError> {
        let work = async {
            let s = self.store.summary(name).await?;
            let arn = s.stream.arn.clone();
            let (mut shards, mut consumers, mut mappings, mut tags) = tokio::try_join!(
                self.store.shards(name),
                self.store.consumers(&arn),
                self.store.mappings(&arn),
                self.store.tags(name),
            )?;
            shards.sort_by(|a, b| a.id.cmp(&b.id));
            consumers.sort_by(|a, b| a.name.cmp(&b.name));
            mappings.sort_by(|a, b| {
                let by_name = a.function_name.cmp(&b.function_name);
                by_name.then_with(|| a.uuid.cmp(&b.uuid))
            });
            tags.sort_by(|a, b| a.key.cmp(&b.key));
            Ok(StreamDetails {
                stream: s.stream,
                max_record_kib: s.max_record_kib.unwrap_or(1024),
                shards,
                consumer_list: consumers,
                mappings,
                tags,
            })
        };
        work.await
            .map_err(|e: KinesisError| e.about("AWS_VALIDATION_ERROR"))
    }
}
