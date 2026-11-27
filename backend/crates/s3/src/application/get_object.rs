use super::S3UseCases;
use crate::{domain::ObjectBody, error::S3Error};

impl S3UseCases {
    /// The object's bytes, streamed. Presigned URLs are unreliable in the emulator.
    #[tracing::instrument(skip(self))]
    pub async fn get_object(&self, bucket: &str, key: &str) -> Result<ObjectBody, S3Error> {
        self.store.get(bucket, key, None).await
    }
}
