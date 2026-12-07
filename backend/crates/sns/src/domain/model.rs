//! Read models serialize as they are (camelCase), matching `web/src/features/sns/types.ts`.

use std::collections::HashMap;

pub use events::domain::Access;
use serde::Serialize;

/// A topic's or a subscription's attributes, as SNS returns them.
pub type Attributes = HashMap<String, String>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Topic {
    pub arn: String,
    pub name: String,
    pub fifo: bool,
    pub display_name: String,
    /// The key that encrypts messages at rest, as set (ID, ARN or alias).
    pub kms_key_id: Option<String>,
    pub confirmed: i64,
    pub pending: i64,
}

/// Whether SNS may use the key of an encrypted queue. `AwsManaged`: AWS refuses (its policy can't
/// let SNS in), the emulator delivers (measured). `Unknown`: the key policy holds what isn't
/// evaluated here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum KeyAccess {
    Allowed,
    Refused,
    Unknown,
    Disabled,
    PendingDeletion,
    AwsManaged,
    Missing,
}

#[derive(Debug, Clone, Serialize)]
pub struct QueueKey {
    pub id: String,
    pub arn: Option<String>,
    pub access: KeyAccess,
}

/// What a delivery depends on. None for what isn't checked: email, HTTP, SMS, another account.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliveryCheck {
    /// The queue policy, or the function's permission.
    pub access: Option<Access>,
    /// The queue's key, when it is encrypted with KMS.
    pub key: Option<QueueKey>,
    pub dead_letter_access: Option<Access>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Subscription {
    /// None while pending confirmation.
    pub arn: Option<String>,
    pub protocol: String,
    pub endpoint: String,
    pub pending: bool,
    pub raw: bool,
    pub filter_policy: Option<String>,
    /// "MessageAttributes" or "MessageBody".
    pub filter_policy_scope: String,
    pub dead_letter_queue_arn: Option<String>,
    pub check: Option<DeliveryCheck>,
}

/// As ListSubscriptionsByTopic lists it.
#[derive(Debug, Clone)]
pub struct ListedSubscription {
    /// "PendingConfirmation" until confirmed.
    pub arn: String,
    pub protocol: String,
    pub endpoint: String,
}

/// The last hour's counts; None: the emulator recorded none.
#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct TopicCounts {
    pub published: Option<i64>,
    pub delivered: Option<i64>,
    pub failed: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicDetails {
    #[serde(flatten)]
    pub topic: Topic,
    pub content_based_deduplication: bool,
    pub policy: Option<String>,
    pub tags: Vec<Tag>,
    pub subscriptions: Vec<Subscription>,
    pub counts: TopicCounts,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Published {
    pub message_id: String,
    pub sequence_number: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttributeType {
    String,
    Number,
}

impl AttributeType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::String => "String",
            Self::Number => "Number",
        }
    }
}

#[derive(Debug, Clone)]
pub struct MessageAttribute {
    pub name: String,
    pub kind: AttributeType,
    /// As sent: a number is trimmed, as SNS takes it.
    pub value: String,
}

/// A message to publish. Empty texts are left out.
#[derive(Debug, Clone)]
pub struct Message {
    pub topic_arn: String,
    pub message: String,
    pub subject: Option<String>,
    pub attributes: Vec<MessageAttribute>,
    pub group_id: Option<String>,
    pub deduplication_id: Option<String>,
}

/// Only what is given changes.
#[derive(Debug, Clone, Default)]
pub struct SubscriptionUpdate {
    pub arn: String,
    pub raw: Option<bool>,
    /// Empty removes it.
    pub filter_policy: Option<String>,
    pub filter_policy_scope: Option<String>,
    pub dead_letter_queue_arn: Option<String>,
}

/// A queue's policy and key, or why they can't be read.
#[derive(Debug, Clone)]
pub enum QueueLookup {
    Found {
        policy: Option<String>,
        kms_key_id: Option<String>,
    },
    Missing,
    /// A policy may deny the console itself.
    Unreadable,
}

#[derive(Debug, Clone)]
pub struct KeyMetadata {
    pub key_id: String,
    pub arn: Option<String>,
    pub state: Option<String>,
    /// "AWS" or "CUSTOMER".
    pub manager: Option<String>,
}

/// A function's policy (None: it has none), or that the function doesn't exist.
#[derive(Debug, Clone)]
pub enum FunctionLookup {
    Found(Option<String>),
    Missing,
}
