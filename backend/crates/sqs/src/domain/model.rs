use std::collections::BTreeMap;

/// 1 MiB: the emulator's (and AWS's) message size limit, measured.
pub const MAX_MESSAGE_BYTES: usize = 1024 * 1024;

/// A queue's raw attributes, keyed by attribute name (`QueueArn`, `VisibilityTimeout`…).
pub type Attributes = BTreeMap<String, String>;

#[derive(Debug, Clone)]
pub struct Queue {
    pub name: String,
    pub url: String,
    pub attributes: Attributes,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Redrive {
    pub dlq_arn: String,
    pub max_receive_count: i64,
}

#[derive(Debug, Clone)]
pub struct QueueDetails {
    pub queue: Queue,
    /// Every queue, to find which ones use this queue as their dead-letter queue.
    pub all: Vec<Queue>,
    pub tags: BTreeMap<String, String>,
}

#[derive(Debug, Clone)]
pub struct NewQueue {
    pub name: String,
    pub fifo: bool,
    pub visibility_timeout: i64,
    pub retention_seconds: i64,
    pub delay_seconds: i64,
    pub content_based_deduplication: bool,
    pub dead_letter_queue: Option<String>,
    pub max_receive_count: i64,
}

#[derive(Debug, Clone)]
pub struct MessageAttribute {
    pub name: String,
    pub kind: String,
    pub value: String,
}

#[derive(Debug, Clone)]
pub struct OutgoingMessage {
    pub body: String,
    pub attributes: Vec<MessageAttribute>,
    pub delay_seconds: Option<i32>,
    pub group_id: Option<String>,
    pub deduplication_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct Sent {
    pub message_id: String,
    pub sequence_number: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ReceiveOptions {
    pub max: i32,
    /// None: the queue's own visibility timeout.
    pub visibility_timeout: Option<i32>,
    pub wait_seconds: i32,
}

#[derive(Debug, Clone)]
pub struct Message {
    pub message_id: String,
    pub receipt_handle: String,
    pub body: String,
    pub attributes: Vec<MessageAttribute>,
    pub receive_count: i64,
    pub sent_at_millis: Option<i64>,
    pub first_received_at_millis: Option<i64>,
    pub group_id: Option<String>,
    pub deduplication_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct MoveTask {
    pub status: String,
    pub moved: i64,
    pub to_move: Option<i64>,
    pub started_at_millis: Option<i64>,
    pub failure_reason: Option<String>,
}
