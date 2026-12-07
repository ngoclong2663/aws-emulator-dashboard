use futures::future::try_join_all;

use super::SnsUseCases;
use crate::{
    domain::{Topic, rules},
    error::SnsError,
};

impl SnsUseCases {
    /// By name, then ARN.
    #[tracing::instrument(skip(self))]
    pub async fn list_topics(&self) -> Result<Vec<Topic>, SnsError> {
        let arns = self.store.topic_arns().await?;
        let found = try_join_all(arns.into_iter().filter(|a| !a.is_empty()).map(
            |arn| async move {
                match self.store.topic_attributes(&arn).await {
                    Ok(a) => Ok(Some(rules::topic_of(&arn, Some(&a)))),
                    // A topic deleted between the two calls is left out.
                    Err(SnsError::Aws(f))
                        if f.code.as_deref().is_some_and(|c| c.starts_with("NotFound")) =>
                    {
                        Ok(None)
                    }
                    Err(e) => Err(e),
                }
            },
        ))
        .await?;
        let mut topics: Vec<Topic> = found.into_iter().flatten().collect();
        topics.sort_by(|x, y| x.name.cmp(&y.name).then_with(|| x.arn.cmp(&y.arn)));
        Ok(topics)
    }
}
