//! Read models serialize as they are (camelCase), matching `web/src/features/kinesis/types.ts`.

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stream {
    pub name: String,
    pub arn: String,
    /// CREATING, ACTIVE, UPDATING or DELETING.
    pub status: String,
    /// "on-demand" or "provisioned".
    pub mode: String,
    pub open_shards: i64,
    pub retention_hours: i64,
    /// The key, as the stream reports it (an ID or ARN), or None when not encrypted.
    pub kms_key_id: Option<String>,
    pub consumers: i64,
    pub created_at: Option<String>,
}

/// DescribeStreamSummary's answer.
#[derive(Debug, Clone)]
pub struct Summary {
    pub stream: Stream,
    pub max_record_kib: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shard {
    pub id: String,
    pub parent: Option<String>,
    pub adjacent_parent: Option<String>,
    /// A closed shard takes no more records; its records stay readable for the retention period.
    pub open: bool,
    pub starting_hash_key: String,
    pub ending_hash_key: String,
    pub starting_sequence_number: String,
    pub ending_sequence_number: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Consumer {
    pub name: String,
    pub arn: String,
    pub status: String,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamMapping {
    pub uuid: String,
    pub function_name: String,
    pub state: String,
    pub starting_position: Option<String>,
    pub batch_size: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Tag {
    pub key: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamDetails {
    #[serde(flatten)]
    pub stream: Stream,
    #[serde(rename = "maxRecordKiB")]
    pub max_record_kib: i64,
    pub shards: Vec<Shard>,
    pub consumer_list: Vec<Consumer>,
    pub mappings: Vec<StreamMapping>,
    pub tags: Vec<Tag>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PutResult {
    pub shard_id: String,
    pub sequence_number: String,
}

/// `text`: the data as UTF-8, or None when it isn't.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub sequence_number: String,
    pub partition_key: String,
    pub arrived_at: Option<String>,
    pub text: Option<String>,
    pub base64: String,
    pub bytes: usize,
}

/// `caught_up`: the last read reached the newest record. `ended`: a closed shard read to its end;
/// its records go on in `child_shards`.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadResult {
    pub records: Vec<Record>,
    pub caught_up: bool,
    pub ended: bool,
    pub child_shards: Vec<String>,
    /// Goes on after this read; None once a closed shard is read to its end.
    pub next_iterator: Option<String>,
}

/// One GetRecords answer.
#[derive(Debug, Clone, Default)]
pub struct RecordsPage {
    pub records: Vec<Record>,
    pub millis_behind: Option<i64>,
    pub child_shards: Vec<String>,
    pub next_iterator: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PutRequest {
    pub stream: String,
    pub partition_key: String,
    pub data: String,
    /// Empty: none.
    pub explicit_hash_key: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ReadRequest {
    pub stream: String,
    pub shard: String,
    /// TRIM_HORIZON, LATEST, AT_SEQUENCE_NUMBER, AFTER_SEQUENCE_NUMBER or AT_TIMESTAMP.
    pub position: String,
    pub sequence_number: Option<String>,
    /// Milliseconds since the epoch.
    pub timestamp_millis: Option<i64>,
    pub limit: i64,
    /// The `next_iterator` of an earlier read: the read goes on from there.
    pub iterator: Option<String>,
}

/// Only what is given changes.
#[derive(Debug, Clone)]
pub struct StreamUpdate {
    pub name: String,
    pub shards: Option<i64>,
    pub retention_hours: Option<i64>,
}
