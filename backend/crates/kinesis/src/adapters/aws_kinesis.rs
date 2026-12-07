use async_trait::async_trait;
use aws_sdk_kinesis::{
    primitives::{Blob, DateTime},
    types::{ScalingType, ShardIteratorType},
};
use shared::aws::{AwsClients, aws_failure, iso_from_nanos};

use crate::{
    domain::{
        Consumer, PutRequest, PutResult, ReadRequest, RecordsPage, Shard, Stream, StreamMapping,
        Summary, Tag, rules,
    },
    error::KinesisError,
    ports::out::StreamStore,
};

type R<T> = Result<T, KinesisError>;

/// [`StreamStore`] backed by the AWS SDK pointed at the emulator.
pub struct AwsStreamStore {
    aws: AwsClients,
}

impl AwsStreamStore {
    pub fn new(aws: AwsClients) -> Self {
        Self { aws }
    }
}

fn owned(value: Option<&str>) -> String {
    value.unwrap_or_default().to_owned()
}

fn iso(date: Option<&DateTime>) -> Option<String> {
    date.map(|d| iso_from_nanos(d.as_nanos()))
}

fn to_i32(n: i64) -> i32 {
    i32::try_from(n).unwrap_or(i32::MAX)
}

#[async_trait]
impl StreamStore for AwsStreamStore {
    async fn stream_names(&self) -> R<Vec<String>> {
        let aws = self.aws.get().await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws.kinesis.list_streams().set_next_token(token);
            let out = call.send().await.map_err(aws_failure)?;
            match &out.stream_summaries {
                Some(summaries) => all.extend(summaries.iter().map(|s| s.stream_name().to_owned())),
                None => all.extend(out.stream_names().iter().cloned()),
            }
            token = out
                .has_more_streams()
                .then(|| out.next_token().map(str::to_owned))
                .flatten();
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn summary(&self, name: &str) -> R<Summary> {
        let aws = self.aws.get().await?;
        let call = aws.kinesis.describe_stream_summary().stream_name(name);
        let out = call.send().await.map_err(aws_failure)?;
        let s = out.stream_description_summary();
        let mode = s
            .and_then(|s| s.stream_mode_details())
            .map(|m| m.stream_mode().as_str());
        let encrypted = s.and_then(|s| s.encryption_type()).map(|e| e.as_str()) == Some("KMS");
        Ok(Summary {
            stream: Stream {
                name: s.map_or_else(|| name.to_owned(), |s| s.stream_name().to_owned()),
                arn: owned(s.map(|s| s.stream_arn())),
                status: owned(s.map(|s| s.stream_status().as_str())),
                mode: rules::stream_mode(mode),
                open_shards: s.map_or(0, |s| i64::from(s.open_shard_count())),
                retention_hours: s.map_or(24, |s| i64::from(s.retention_period_hours())),
                kms_key_id: s
                    .filter(|_| encrypted)
                    .and_then(|s| s.key_id())
                    .map(str::to_owned),
                consumers: s.and_then(|s| s.consumer_count()).map_or(0, i64::from),
                created_at: iso(s.map(|s| s.stream_creation_timestamp())),
            },
            max_record_kib: s.and_then(|s| s.max_record_size_in_kib()).map(i64::from),
        })
    }

    async fn shards(&self, name: &str) -> R<Vec<Shard>> {
        let aws = self.aws.get().await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws.kinesis.list_shards();
            // The first call names the stream; the next ones only carry the token.
            let call = match token {
                Some(t) => call.next_token(t),
                None => call.stream_name(name),
            };
            let out = call.send().await.map_err(aws_failure)?;
            all.extend(out.shards().iter().map(|x| {
                let hash = x.hash_key_range();
                let range = x.sequence_number_range();
                let ending = range
                    .and_then(|r| r.ending_sequence_number())
                    .filter(|e| !e.is_empty());
                Shard {
                    id: x.shard_id().to_owned(),
                    parent: x.parent_shard_id().map(str::to_owned),
                    adjacent_parent: x.adjacent_parent_shard_id().map(str::to_owned),
                    open: ending.is_none(),
                    starting_hash_key: owned(hash.map(|h| h.starting_hash_key())),
                    ending_hash_key: owned(hash.map(|h| h.ending_hash_key())),
                    starting_sequence_number: owned(range.map(|r| r.starting_sequence_number())),
                    ending_sequence_number: range
                        .and_then(|r| r.ending_sequence_number())
                        .map(str::to_owned),
                }
            }));
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn consumers(&self, arn: &str) -> R<Vec<Consumer>> {
        let aws = self.aws.get().await?;
        let mut all = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let call = aws.kinesis.list_stream_consumers().stream_arn(arn);
            let out = call
                .set_next_token(token)
                .send()
                .await
                .map_err(aws_failure)?;
            all.extend(out.consumers().iter().map(|c| Consumer {
                name: c.consumer_name().to_owned(),
                arn: c.consumer_arn().to_owned(),
                status: c.consumer_status().as_str().to_owned(),
                created_at: iso(Some(c.consumer_creation_timestamp())),
            }));
            token = out.next_token().map(str::to_owned);
            if token.is_none() {
                return Ok(all);
            }
        }
    }

    async fn mappings(&self, arn: &str) -> R<Vec<StreamMapping>> {
        let aws = self.aws.get().await?;
        let mut all = Vec::new();
        let mut marker: Option<String> = None;
        loop {
            let call = aws
                .lambda
                .list_event_source_mappings()
                .event_source_arn(arn);
            let out = call.set_marker(marker).send().await.map_err(aws_failure)?;
            all.extend(out.event_source_mappings().iter().map(|m| StreamMapping {
                uuid: owned(m.uuid()),
                function_name: rules::function_name(m.function_arn()),
                state: owned(m.state()),
                starting_position: m.starting_position().map(|p| p.as_str().to_owned()),
                batch_size: m.batch_size().map(i64::from),
            }));
            marker = out.next_marker().map(str::to_owned);
            if marker.is_none() {
                return Ok(all);
            }
        }
    }

    /// 50 tags a call, then from the last key.
    async fn tags(&self, name: &str) -> R<Vec<Tag>> {
        let aws = self.aws.get().await?;
        let mut all: Vec<Tag> = Vec::new();
        let mut start: Option<String> = None;
        loop {
            let call = aws.kinesis.list_tags_for_stream().stream_name(name);
            let out = call
                .set_exclusive_start_tag_key(start)
                .send()
                .await
                .map_err(aws_failure)?;
            let page: Vec<Tag> = out
                .tags()
                .iter()
                .map(|t| Tag {
                    key: t.key().to_owned(),
                    value: owned(t.value()),
                })
                .collect();
            start = page.last().map(|t| t.key.clone());
            let empty = page.is_empty();
            all.extend(page);
            if !out.has_more_tags() || empty {
                return Ok(all);
            }
        }
    }

    async fn put(&self, r: &PutRequest) -> R<PutResult> {
        let aws = self.aws.get().await?;
        let call = aws
            .kinesis
            .put_record()
            .stream_name(&r.stream)
            .partition_key(&r.partition_key)
            .data(Blob::new(r.data.as_bytes()))
            .set_explicit_hash_key(r.explicit_hash_key.clone());
        let out = call.send().await.map_err(aws_failure)?;
        Ok(PutResult {
            shard_id: out.shard_id().to_owned(),
            sequence_number: out.sequence_number().to_owned(),
        })
    }

    async fn iterator(&self, r: &ReadRequest) -> R<Option<String>> {
        let aws = self.aws.get().await?;
        let call = aws
            .kinesis
            .get_shard_iterator()
            .stream_name(&r.stream)
            .shard_id(&r.shard)
            .shard_iterator_type(ShardIteratorType::from(r.position.as_str()))
            .set_starting_sequence_number(r.sequence_number.clone())
            .set_timestamp(r.timestamp_millis.map(DateTime::from_millis));
        let out = call.send().await.map_err(aws_failure)?;
        Ok(out.shard_iterator().map(str::to_owned))
    }

    async fn records(&self, iterator: &str, limit: i64) -> R<RecordsPage> {
        let aws = self.aws.get().await?;
        let call = aws.kinesis.get_records().shard_iterator(iterator);
        let out = call
            .limit(to_i32(limit))
            .send()
            .await
            .map_err(aws_failure)?;
        Ok(RecordsPage {
            records: out
                .records()
                .iter()
                .map(|r| {
                    let arrived = iso(r.approximate_arrival_timestamp());
                    rules::record(
                        r.sequence_number(),
                        r.partition_key().unwrap_or_default(),
                        arrived,
                        r.data().as_ref(),
                    )
                })
                .collect(),
            millis_behind: out.millis_behind_latest(),
            child_shards: out
                .child_shards()
                .iter()
                .map(|c| c.shard_id().to_owned())
                .collect(),
            next_iterator: out.next_shard_iterator().map(str::to_owned),
        })
    }

    async fn set_retention(&self, name: &str, hours: i64, increase: bool) -> R<()> {
        let aws = self.aws.get().await?;
        if increase {
            let call = aws.kinesis.increase_stream_retention_period();
            let call = call.stream_name(name).retention_period_hours(to_i32(hours));
            call.send().await.map_err(aws_failure)?;
        } else {
            let call = aws.kinesis.decrease_stream_retention_period();
            let call = call.stream_name(name).retention_period_hours(to_i32(hours));
            call.send().await.map_err(aws_failure)?;
        }
        Ok(())
    }

    async fn set_shard_count(&self, name: &str, shards: i64) -> R<()> {
        let aws = self.aws.get().await?;
        let call = aws
            .kinesis
            .update_shard_count()
            .stream_name(name)
            .target_shard_count(to_i32(shards))
            .scaling_type(ScalingType::UniformScaling);
        call.send().await.map_err(aws_failure)?;
        Ok(())
    }
}
