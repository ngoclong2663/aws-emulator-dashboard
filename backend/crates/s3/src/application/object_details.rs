use super::S3UseCases;
use crate::{domain::ObjectHead, error::S3Error};

pub struct ObjectDetails {
    pub head: ObjectHead,
    pub tags: Vec<(String, String)>,
}

impl S3UseCases {
    #[tracing::instrument(skip(self))]
    pub async fn object_details(&self, bucket: &str, key: &str) -> Result<ObjectDetails, S3Error> {
        let (head, tags) = tokio::join!(self.store.head(bucket, key), self.store.tags(bucket, key));
        Ok(ObjectDetails {
            head: head?,
            tags: tags.unwrap_or_default(),
        })
    }
}
