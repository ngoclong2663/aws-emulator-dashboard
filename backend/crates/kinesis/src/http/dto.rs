//! The checks of `web/src/features/kinesis/schemas/kinesis-schemas.ts`, with the same messages.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, length},
};

use crate::domain::{PutRequest, ReadRequest, StreamUpdate, rules};

fn regex(pattern: &str) -> Regex {
    Regex::new(pattern).expect("valid regex")
}

static NAME: LazyLock<Regex> = LazyLock::new(|| regex(r"^[a-zA-Z0-9_.-]{1,128}$"));
static SEQUENCE_NUMBER: LazyLock<Regex> = LazyLock::new(|| regex(r"^(0|[1-9][0-9]{0,128})$"));
static HASH_KEY: LazyLock<Regex> = LazyLock::new(|| regex(r"^(0|[1-9][0-9]{0,38})$"));
/// Zod's `z.iso.datetime({ offset: true })`: seconds required, a `Z` or an offset.
static DATE_TIME: LazyLock<Regex> = LazyLock::new(|| {
    let date = r"(?:(?:[0-9][0-9][2468][048]|[0-9][0-9][13579][26]|[0-9][0-9]0[48]|[02468][048]00|[13579][26]00)-02-29|[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|(?:02)-(?:0[1-9]|1[0-9]|2[0-8])))";
    let time = r"(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?";
    let offset = r"(?:Z|([+-](?:[01][0-9]|2[0-3]):[0-5][0-9]))";
    regex(&format!("^{date}T(?:{time}{offset})$"))
});

const POSITIONS: [&str; 5] = [
    "TRIM_HORIZON",
    "LATEST",
    "AT_SEQUENCE_NUMBER",
    "AFTER_SEQUENCE_NUMBER",
    "AT_TIMESTAMP",
];
/// A record and its partition key.
const MAX_RECORD_BYTES: usize = 1024 * 1024;

fn name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    let found = issues.string(m, field);
    if let Some(n) = &found {
        issues.check(NAME.is_match(n), field, "Not a stream name");
    }
    found
}

pub fn stream_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let found = name(&mut issues, m, "name");
    issues.finish()?;
    Ok(found.unwrap_or_default())
}

/// At most 2^128 - 1, the largest hash key.
fn small_enough(key: &str) -> bool {
    !key.is_empty() && key.bytes().all(|b| b.is_ascii_digit()) && key.parse::<u128>().is_ok()
}

pub fn put(body: Option<&Value>) -> Result<PutRequest, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let stream = name(&mut issues, m, "stream");
    let partition_key = issues.string(m, "partitionKey");
    if let Some(k) = &partition_key {
        issues.check(!k.is_empty(), "partitionKey", "Enter a partition key");
        issues.check(length(k) <= 256, "partitionKey", "At most 256 characters");
    }
    let data = issues.string(m, "data");
    let explicit_hash_key = issues.empty_or(m, "explicitHashKey", |k| {
        let mut wrong = vec![];
        if !HASH_KEY.is_match(k) {
            wrong.push("A whole number");
        }
        if !small_enough(k) {
            wrong.push("At most 2^128 - 1");
        }
        wrong
    });
    if !issues.aborted() {
        let size = data.as_deref().unwrap_or_default().len()
            + partition_key.as_deref().unwrap_or_default().len();
        let message = "A record and its partition key can be at most 1 MiB";
        issues.check(size <= MAX_RECORD_BYTES, "data", message);
    }
    issues.finish()?;
    Ok(PutRequest {
        stream: stream.unwrap_or_default(),
        partition_key: partition_key.unwrap_or_default(),
        data: data.unwrap_or_default(),
        explicit_hash_key: explicit_hash_key.filter(|k| !k.is_empty()),
    })
}

pub fn read(body: Option<&Value>) -> Result<ReadRequest, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let stream = name(&mut issues, m, "stream");
    let shard = issues.string(m, "shard");
    if let Some(s) = &shard {
        issues.check(NAME.is_match(s), "shard", "Not a shard ID");
    }
    let position = issues.one_of(m, "position", &POSITIONS);
    let sequence_number = issues.empty_or(m, "sequenceNumber", |s| {
        if SEQUENCE_NUMBER.is_match(s) {
            vec![]
        } else {
            vec!["A sequence number is digits only"]
        }
    });
    let timestamp = issues.empty_or(m, "timestamp", |t| {
        if DATE_TIME.is_match(t) {
            vec![]
        } else {
            vec!["A date and time, such as 2026-12-07T10:00:00Z"]
        }
    });
    let limit = match m.get("limit") {
        None => Some(25),
        Some(_) => issues.int(m, "limit"),
    };
    if let Some(n) = limit {
        issues.check(n >= 1, "limit", "At least 1");
        issues.check(n <= 100, "limit", "At most 100");
    }
    let iterator = issues.opt_string(m, "iterator");
    if let Some(i) = &iterator {
        let min = "Too small: expected string to have >=1 characters";
        issues.check(!i.is_empty(), "iterator", min);
        let max = "Too big: expected string to have <=4096 characters";
        issues.check(length(i) <= 4096, "iterator", max);
    }
    let position = position.unwrap_or_default();
    let sequence_number = sequence_number.filter(|s| !s.is_empty());
    let timestamp = timestamp.filter(|t| !t.is_empty());
    if !issues.aborted() {
        // An earlier read's iterator says where to go on from.
        let from_iterator = iterator.as_deref().is_some_and(|i| !i.is_empty());
        let by_number = position.ends_with("SEQUENCE_NUMBER");
        let ok = from_iterator || !by_number || sequence_number.is_some();
        issues.check(ok, "sequenceNumber", "Enter a sequence number");
        let ok = from_iterator || position != "AT_TIMESTAMP" || timestamp.is_some();
        issues.check(ok, "timestamp", "Enter a date and time");
    }
    issues.finish()?;
    let by_number = position.ends_with("SEQUENCE_NUMBER");
    let at_time = position == "AT_TIMESTAMP";
    Ok(ReadRequest {
        stream: stream.unwrap_or_default(),
        shard: shard.unwrap_or_default(),
        sequence_number: sequence_number.filter(|_| by_number),
        timestamp_millis: timestamp
            .filter(|_| at_time)
            .and_then(|t| rules::timestamp_millis(&t)),
        position,
        limit: limit.unwrap_or(25),
        iterator,
    })
}

/// Only what is sent changes.
pub fn stream_update(body: Option<&Value>) -> Result<StreamUpdate, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let stream = name(&mut issues, m, "name");
    let shards = issues.opt_int(m, "shards");
    if let Some(n) = shards {
        issues.check(n >= 1, "shards", "At least 1");
        issues.check(n <= 500, "shards", "At most 500");
    }
    let retention_hours = issues.opt_int(m, "retentionHours");
    if let Some(h) = retention_hours {
        issues.check(h >= 24, "retentionHours", "At least 24 hours");
        let message = "At most 8,760 hours (365 days)";
        issues.check(h <= 8760, "retentionHours", message);
    }
    if !issues.aborted() && !m.contains_key("shards") && !m.contains_key("retentionHours") {
        issues.form("Nothing to change");
    }
    issues.finish()?;
    Ok(StreamUpdate {
        name: stream.unwrap_or_default(),
        shards,
        retention_hours,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn refusal(e: AppError) -> (String, Value) {
        (e.message, *e.details.unwrap_or_default())
    }

    /// Answers checked against the Zod schema itself.
    #[test]
    fn refuses_as_zod() {
        let put_with = |key: &str| {
            put(Some(
                &json!({ "stream": "s", "partitionKey": "p", "data": "", "explicitHashKey": key }),
            ))
        };
        let fields = |r: Result<PutRequest, AppError>| refusal(r.unwrap_err()).1;
        assert_eq!(
            fields(put_with("abc")),
            json!({ "fields": { "explicitHashKey": ["A whole number", "At most 2^128 - 1"] } })
        );
        assert_eq!(
            fields(put_with("0123")),
            json!({ "fields": { "explicitHashKey": ["A whole number"] } })
        );
        assert_eq!(
            fields(put_with("340282366920938463463374607431768211456")),
            json!({ "fields": { "explicitHashKey": ["At most 2^128 - 1"] } })
        );
        assert_eq!(
            fields(put_with(&"1".repeat(40))),
            json!({ "fields": { "explicitHashKey": ["A whole number", "At most 2^128 - 1"] } })
        );
        assert_eq!(
            put_with("340282366920938463463374607431768211455")
                .unwrap()
                .explicit_hash_key
                .as_deref(),
            Some("340282366920938463463374607431768211455")
        );
        let read_of = |v: Value| refusal(read(Some(&v)).unwrap_err());
        assert_eq!(
            read_of(json!({ "stream": "s", "shard": "x", "position": "AT_SEQUENCE_NUMBER" })),
            (
                "Enter a sequence number".into(),
                json!({ "fields": { "sequenceNumber": ["Enter a sequence number"] } })
            )
        );
        assert_eq!(
            read_of(
                json!({ "stream": "s", "shard": "x", "position": "AT_TIMESTAMP", "timestamp": "", "limit": 0 })
            ),
            (
                "At least 1".into(),
                json!({ "fields": { "limit": ["At least 1"], "timestamp": ["Enter a date and time"] } })
            )
        );
        assert_eq!(
            read_of(json!({ "stream": "s", "shard": "x", "position": "LATEST", "limit": 101.5 })).1,
            json!({ "fields": { "limit": ["Invalid input: expected int, received number"] } })
        );
        assert_eq!(
            refusal(
                stream_update(Some(
                    &json!({ "name": "s", "shards": 0, "retentionHours": 9000 })
                ))
                .unwrap_err()
            )
            .1,
            json!({ "fields": { "shards": ["At least 1"], "retentionHours": ["At most 8,760 hours (365 days)"] } })
        );
        assert_eq!(
            refusal(stream_update(Some(&json!({ "name": "s" }))).unwrap_err()).1,
            json!({ "fields": {}, "form": ["Nothing to change"] })
        );
    }

    #[test]
    fn takes_dates_as_zod() {
        for ok in [
            "2026-12-07T10:00:00Z",
            "2026-12-07T10:00:00+07:00",
            "2024-02-29T23:59:59.123456Z",
        ] {
            assert!(DATE_TIME.is_match(ok), "{ok}");
        }
        for bad in [
            "2026-12-07",
            "2026-12-07T10:00Z",
            "2025-02-29T00:00:00Z",
            "2026-12-07T24:00:00Z",
            "2026-12-07T10:00:00+24:00",
            "2026-12-07 10:00:00Z",
        ] {
            assert!(!DATE_TIME.is_match(bad), "{bad}");
        }
        let r = read(Some(&json!({ "stream": "s", "shard": "shardId-1", "position": "AT_TIMESTAMP", "timestamp": "1970-01-01T00:00:01Z", "sequenceNumber": "5" }))).unwrap();
        assert_eq!(
            (r.timestamp_millis, r.sequence_number, r.limit),
            (Some(1000), None, 25)
        );
        let it = read(Some(&json!({ "stream": "s", "shard": "x", "position": "AT_SEQUENCE_NUMBER", "iterator": "abc" }))).unwrap();
        assert_eq!(it.iterator.as_deref(), Some("abc"));
        let empty = json!({ "stream": "s", "shard": "x", "position": "AT_SEQUENCE_NUMBER", "iterator": "" });
        assert_eq!(
            refusal(read(Some(&empty)).unwrap_err()).1,
            json!({ "fields": { "iterator": ["Too small: expected string to have >=1 characters"], "sequenceNumber": ["Enter a sequence number"] } })
        );
    }
}
