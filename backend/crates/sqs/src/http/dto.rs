//! DTOs. JSON is camelCase, matching `web/src/features/sqs/types.ts`.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use shared::aws::iso_from_millis;
use validator::Validate;

use crate::domain::{
    Message, MessageAttribute, MoveTask, Queue, QueueDetails,
    rules::{name_from_arn, number, redrive},
};

const fn d30() -> i64 {
    30
}
const fn d_retention() -> i64 {
    345_600
}
const fn d3() -> i64 {
    3
}
const fn d10() -> i32 {
    10
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateQueueRequest {
    #[validate(length(min = 1, max = 80, message = "Enter a queue name"))]
    pub name: String,
    #[serde(default)]
    pub fifo: bool,
    #[serde(default = "d30")]
    #[validate(range(min = 0, max = 43200, message = "Visibility timeout: 0–43200"))]
    pub visibility_timeout: i64,
    #[serde(default = "d_retention")]
    #[validate(range(min = 60, max = 1209600, message = "Retention: 60–1209600"))]
    pub retention_seconds: i64,
    #[serde(default)]
    #[validate(range(min = 0, max = 900, message = "Delay: 0–900"))]
    pub delay_seconds: i64,
    #[serde(default)]
    pub content_based_deduplication: bool,
    #[serde(default)]
    pub dead_letter_queue: String,
    #[serde(default = "d3")]
    #[validate(range(min = 1, max = 1000, message = "Maximum receives: 1–1000"))]
    pub max_receive_count: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
pub enum AttributeType {
    String,
    Number,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AttributeRequest {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: AttributeType,
    pub value: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct SendMessageRequest {
    #[validate(length(min = 1, message = "Enter a message body"))]
    pub body: String,
    #[serde(default)]
    #[validate(length(max = 10, message = "At most 10 attributes"))]
    pub attributes: Vec<AttributeRequest>,
    #[serde(default)]
    #[validate(range(min = 0, max = 900))]
    pub delay_seconds: i32,
    #[serde(default)]
    pub group_id: String,
    #[serde(default)]
    pub deduplication_id: String,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveRequest {
    #[serde(default = "d10")]
    #[validate(range(min = 1, max = 10))]
    pub max: i32,
    #[validate(range(min = 0, max = 43200))]
    pub visibility_timeout: Option<i32>,
    #[serde(default)]
    #[validate(range(min = 0, max = 20))]
    pub wait_seconds: i32,
}

#[derive(Debug, Deserialize, Validate)]
#[serde(rename_all = "camelCase")]
pub struct DeleteMessagesRequest {
    #[validate(length(min = 1, max = 100, message = "Select at least one message"))]
    pub receipt_handles: Vec<String>,
}

impl From<AttributeRequest> for MessageAttribute {
    fn from(a: AttributeRequest) -> Self {
        let kind = match a.kind {
            AttributeType::String => "String",
            AttributeType::Number => "Number",
        };
        Self {
            name: a.name.trim().to_owned(),
            kind: kind.into(),
            value: a.value,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueSummaryDto {
    name: String,
    url: String,
    arn: String,
    #[serde(rename = "type")]
    kind: &'static str,
    available: i64,
    in_flight: i64,
    delayed: i64,
    created_at: Option<String>,
    dead_letter_queue: Option<String>,
    source_queues: Vec<String>,
}

impl QueueSummaryDto {
    pub fn new(queue: &Queue, all: &[Queue]) -> Self {
        let a = &queue.attributes;
        let arn = a.get("QueueArn").cloned().unwrap_or_default();
        Self {
            name: queue.name.clone(),
            url: queue.url.clone(),
            kind: if a.get("FifoQueue").map(String::as_str) == Some("true") {
                "fifo"
            } else {
                "standard"
            },
            available: number(a, "ApproximateNumberOfMessages"),
            in_flight: number(a, "ApproximateNumberOfMessagesNotVisible"),
            delayed: number(a, "ApproximateNumberOfMessagesDelayed"),
            created_at: a
                .get("CreatedTimestamp")
                .and_then(|v| v.parse::<i64>().ok())
                .map(|s| iso_from_millis(s * 1000)),
            dead_letter_queue: redrive(a).map(|r| name_from_arn(&r.dlq_arn).to_owned()),
            source_queues: all
                .iter()
                .filter(|q| redrive(&q.attributes).is_some_and(|r| r.dlq_arn == arn))
                .map(|q| q.name.clone())
                .collect(),
            arn,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueDetailsDto {
    #[serde(flatten)]
    summary: QueueSummaryDto,
    visibility_timeout: i64,
    retention_seconds: i64,
    delay_seconds: i64,
    max_message_bytes: i64,
    receive_wait_seconds: i64,
    content_based_deduplication: bool,
    max_receive_count: Option<i64>,
    tags: BTreeMap<String, String>,
}

impl From<QueueDetails> for QueueDetailsDto {
    fn from(d: QueueDetails) -> Self {
        let a = &d.queue.attributes;
        Self {
            summary: QueueSummaryDto::new(&d.queue, &d.all),
            visibility_timeout: number(a, "VisibilityTimeout"),
            retention_seconds: number(a, "MessageRetentionPeriod"),
            delay_seconds: number(a, "DelaySeconds"),
            max_message_bytes: number(a, "MaximumMessageSize"),
            receive_wait_seconds: number(a, "ReceiveMessageWaitTimeSeconds"),
            content_based_deduplication: a.get("ContentBasedDeduplication").map(String::as_str)
                == Some("true"),
            max_receive_count: redrive(a).map(|r| r.max_receive_count),
            tags: d.tags,
        }
    }
}

#[derive(Serialize)]
pub struct AttributeDto {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    value: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageDto {
    message_id: String,
    receipt_handle: String,
    body: String,
    attributes: Vec<AttributeDto>,
    receive_count: i64,
    sent_at: Option<String>,
    first_received_at: Option<String>,
    group_id: Option<String>,
    deduplication_id: Option<String>,
}

impl From<Message> for MessageDto {
    fn from(m: Message) -> Self {
        Self {
            message_id: m.message_id,
            receipt_handle: m.receipt_handle,
            body: m.body,
            attributes: m
                .attributes
                .into_iter()
                .map(|a| AttributeDto {
                    name: a.name,
                    kind: a.kind,
                    value: a.value,
                })
                .collect(),
            receive_count: m.receive_count,
            sent_at: m.sent_at_millis.map(iso_from_millis),
            first_received_at: m.first_received_at_millis.map(iso_from_millis),
            group_id: m.group_id,
            deduplication_id: m.deduplication_id,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveTaskDto {
    status: String,
    moved: i64,
    to_move: Option<i64>,
    started_at: Option<String>,
    failure_reason: Option<String>,
}

impl From<MoveTask> for MoveTaskDto {
    fn from(t: MoveTask) -> Self {
        Self {
            status: t.status,
            moved: t.moved,
            to_move: t.to_move,
            started_at: t.started_at_millis.map(iso_from_millis),
            failure_reason: t.failure_reason,
        }
    }
}
