use std::collections::BTreeSet;

use super::S3UseCases;
use crate::{domain::DeleteFailure, error::S3Error};

pub struct DeleteResult {
    pub deleted: u64,
    pub errors: Vec<DeleteFailure>,
}

impl S3UseCases {
    /// Deletes keys, and every key under each folder prefix.
    #[tracing::instrument(skip(self))]
    pub async fn delete_objects(
        &self,
        bucket: &str,
        keys: &[String],
        prefixes: &[String],
    ) -> Result<DeleteResult, S3Error> {
        if keys.is_empty() && prefixes.is_empty() {
            return Err(S3Error::Invalid(
                "Select at least one object or folder".into(),
            ));
        }
        let mut all: BTreeSet<String> = keys.iter().cloned().collect();
        for prefix in prefixes {
            all.extend(self.store.keys_under_prefix(bucket, prefix).await?);
        }
        let all: Vec<String> = all.into_iter().collect();
        let (deleted, errors) = self.store.delete_keys(bucket, &all).await?;
        Ok(DeleteResult { deleted, errors })
    }
}
