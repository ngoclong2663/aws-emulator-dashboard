use super::S3UseCases;
use crate::{domain::Listing, error::S3Error};

impl S3UseCases {
    /// One folder level (`Delimiter=/`). `search` narrows the prefix within the folder.
    #[tracing::instrument(skip(self))]
    pub async fn list_objects(
        &self,
        bucket: &str,
        prefix: &str,
        search: &str,
        limit: i32,
        token: Option<String>,
    ) -> Result<Listing, S3Error> {
        let mut listing = self
            .store
            .list_objects(bucket, &format!("{prefix}{search}"), limit, token)
            .await?;
        // The folder marker of the current prefix is the folder itself, not a file in it.
        listing
            .objects
            .retain(|o| !o.key.is_empty() && o.key != prefix);
        Ok(listing)
    }
}
