use super::S3UseCases;
use crate::error::S3Error;

impl S3UseCases {
    /// Deletes a bucket. With `force`, empties it first (every object and version).
    #[tracing::instrument(skip(self))]
    pub async fn delete_bucket(&self, bucket: &str, force: bool) -> Result<(), S3Error> {
        if force {
            self.store.empty_bucket(bucket).await?;
        }
        self.store.delete_bucket(bucket).await
    }
}
