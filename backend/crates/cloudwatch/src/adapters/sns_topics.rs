use async_trait::async_trait;
use sns::{SnsUseCases, error::SnsError};

use crate::{domain::Subscription, error::CloudWatchError, ports::out::TopicLookup};

/// [`TopicLookup`] through the SNS module's own topic details.
pub struct SnsTopicLookup {
    sns: SnsUseCases,
}

impl SnsTopicLookup {
    pub fn new(sns: SnsUseCases) -> Self {
        Self { sns }
    }
}

#[async_trait]
impl TopicLookup for SnsTopicLookup {
    async fn subscriptions(&self, arn: &str) -> Result<Option<Vec<Subscription>>, CloudWatchError> {
        match self.sns.get_topic(arn).await {
            Ok(t) => Ok(Some(t.subscriptions)),
            Err(SnsError::TopicNotFound) => Ok(None),
            Err(e) => Err(e.into()),
        }
    }
}
