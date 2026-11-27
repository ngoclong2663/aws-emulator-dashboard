use super::S3UseCases;
use crate::error::S3Error;

impl S3UseCases {
    /// S3 has no folders: a zero-byte object whose key ends with "/".
    #[tracing::instrument(skip(self))]
    pub async fn create_folder(&self, bucket: &str, key: &str) -> Result<(), S3Error> {
        if !key.ends_with('/') {
            return Err(S3Error::Invalid("A folder key ends with /".into()));
        }
        self.store.put_empty(bucket, key).await
    }
}
