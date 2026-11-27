use futures_util::future::join_all;

use super::S3UseCases;
use crate::{
    domain::{Bucket, BucketUsage},
    error::S3Error,
};

pub struct BucketSummary {
    pub bucket: Bucket,
    pub usage: BucketUsage,
}

impl S3UseCases {
    /// Every bucket with its object count and size (cheap locally: at most 1,000 objects each).
    #[tracing::instrument(skip(self))]
    pub async fn list_buckets(&self) -> Result<Vec<BucketSummary>, S3Error> {
        let buckets = self.store.list_buckets().await?;
        let usages = join_all(buckets.iter().map(|b| self.store.usage(&b.name))).await;
        let mut out: Vec<BucketSummary> = buckets
            .into_iter()
            .zip(usages)
            .map(|(bucket, usage)| BucketSummary {
                bucket,
                usage: usage.unwrap_or_default(),
            })
            .collect();
        out.sort_by(|a, b| a.bucket.name.cmp(&b.bucket.name));
        Ok(out)
    }
}
