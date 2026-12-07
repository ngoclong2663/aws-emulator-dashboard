use async_trait::async_trait;

use crate::{
    domain::{
        Attributes, FunctionLookup, KeyMetadata, ListedSubscription, Message, Published,
        QueueLookup, Tag, TopicCounts,
    },
    error::SnsError,
};

type R<T> = Result<T, SnsError>;

/// What the module needs from SNS, and from SQS, KMS, Lambda and CloudWatch to check deliveries.
/// Lists are unsorted.
#[async_trait]
pub trait TopicStore: Send + Sync + 'static {
    async fn topic_arns(&self) -> R<Vec<String>>;
    async fn topic_attributes(&self, arn: &str) -> R<Attributes>;
    async fn subscriptions(&self, topic_arn: &str) -> R<Vec<ListedSubscription>>;
    async fn subscription_attributes(&self, arn: &str) -> R<Attributes>;
    async fn tags(&self, arn: &str) -> R<Vec<Tag>>;
    /// The last hour's counts of a topic; none when they can't be read.
    async fn counts(&self, topic_name: &str) -> TopicCounts;
    /// A queue of this account, by name: its policy and key.
    async fn queue(&self, name: &str) -> R<QueueLookup>;
    /// None: KMS doesn't know the key.
    async fn describe_key(&self, id: &str) -> R<Option<KeyMetadata>>;
    async fn key_policy(&self, key_id: &str) -> R<Option<String>>;
    async fn function_policy(&self, name: &str) -> R<FunctionLookup>;
    async fn publish(&self, message: &Message) -> R<Published>;
    async fn set_subscription_attribute(&self, arn: &str, name: &str, value: &str) -> R<()>;
    async fn unsubscribe(&self, arn: &str) -> R<()>;
}
