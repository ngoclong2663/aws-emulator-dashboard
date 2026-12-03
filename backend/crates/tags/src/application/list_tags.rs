use super::TagsUseCases;
use crate::{
    domain::{TagSummary, rules},
    error::TagsError,
};

impl TagsUseCases {
    /// Every user tag in use, with how many resources have each value.
    #[tracing::instrument(skip(self))]
    pub async fn list_tags(&self) -> Result<Vec<TagSummary>, TagsError> {
        Ok(rules::summarize(&self.everything().await?))
    }
}
