use super::S3UseCases;
use crate::error::S3Error;

impl S3UseCases {
    /// Deletes every object, version and delete marker; the bucket stays.
    #[tracing::instrument(skip(self))]
    pub async fn empty_bucket(&self, bucket: &str) -> Result<u64, S3Error> {
        self.store.empty_bucket(bucket).await
    }
}
