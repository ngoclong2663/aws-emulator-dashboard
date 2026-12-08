//! `web/src/server/cloudtrail/trails.ts`: a trail's summary, its event selectors in words, the
//! records of its log files, and why it delivers or doesn't.

use std::io::Read;

use flate2::read::MultiGzDecoder;
use serde_json::Value;
use shared::aws::iso_from_millis;
use stepfunctions::domain::{collate::locale_cmp, json::parse};

use super::{
    events::user_of,
    labels::{service_of, utc},
    model::{
        Check, FileRecord, ObjectRecord, Selector, SelectorsRecord, TrailRecord, TrailStatus,
        TrailSummary, check,
    },
    policy::NeedResult,
};

/// The emulator's limit on objects in one bucket (s3.md).
pub const BUCKET_OBJECT_LIMIT: usize = 1000;
/// How many of the newest log files a trail's page reads.
pub const FILES_SHOWN: usize = 5;

/// `summaryOf` of trails.ts.
pub fn summary_of(t: &TrailRecord, s: Option<&TrailStatus>) -> TrailSummary {
    TrailSummary {
        name: t.name.clone().unwrap_or_default(),
        arn: t.arn.clone().unwrap_or_default(),
        bucket: t.bucket.clone().unwrap_or_default(),
        prefix: t.prefix.clone().filter(|p| !p.is_empty()),
        home_region: t.home_region.clone().unwrap_or_default(),
        multi_region: t.multi_region.unwrap_or_default(),
        logging: s.and_then(|s| s.is_logging).unwrap_or_default(),
        latest_delivery: s.and_then(|s| s.latest_delivery_ms).map(iso_from_millis),
        latest_delivery_error: s
            .and_then(|s| s.latest_delivery_error.clone())
            .filter(|e| !e.is_empty()),
    }
}

/// `recordsOf`: the records of a gzipped log file; none when it can't be read.
pub fn records_of(body: &[u8]) -> Vec<FileRecord> {
    let mut bytes = Vec::new();
    if MultiGzDecoder::new(body).read_to_end(&mut bytes).is_err() {
        return vec![];
    }
    let Ok(Value::Object(doc)) = parse(&String::from_utf8_lossy(&bytes)) else {
        return vec![];
    };
    let records = match doc.get("Records") {
        None | Some(Value::Null) => return vec![],
        Some(Value::Array(all)) => all,
        Some(_) => return vec![],
    };
    let text_of = |v: Option<&Value>, fallback: &str| match v {
        None | Some(Value::Null) => fallback.to_owned(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    };
    let mut out = Vec::new();
    let empty = serde_json::Map::new();
    for r in records {
        let r = match r {
            Value::Object(r) => r,
            // `null.eventTime` throws: no records at all.
            Value::Null => return vec![],
            _ => &empty,
        };
        out.push(FileRecord {
            time: r
                .get("eventTime")
                .and_then(Value::as_str)
                .map(str::to_owned),
            name: text_of(r.get("eventName"), ""),
            service: service_of(&text_of(r.get("eventSource"), "")),
            user: user_of(r, None).0,
            category: text_of(r.get("eventCategory"), "Management"),
            error: r
                .get("errorCode")
                .and_then(Value::as_str)
                .map(str::to_owned),
        });
    }
    out
}

/// The log files under the trail's path, newest first.
pub fn newest_logs(objects: &[ObjectRecord], path: &str) -> Vec<ObjectRecord> {
    let mut logs: Vec<ObjectRecord> = objects
        .iter()
        .filter(|o| {
            let key = o.key.as_deref().unwrap_or_default();
            key.starts_with(path) && key.ends_with(".json.gz")
        })
        .cloned()
        .collect();
    logs.sort_by(|a, b| {
        b.modified_ms
            .unwrap_or_default()
            .cmp(&a.modified_ms.unwrap_or_default())
            .then_with(|| {
                locale_cmp(
                    b.key.as_deref().unwrap_or_default(),
                    a.key.as_deref().unwrap_or_default(),
                )
            })
    });
    logs
}

/// `selectorsOf`.
pub fn selectors_of(r: &SelectorsRecord) -> Vec<Selector> {
    r.basic
        .iter()
        .map(|s| {
            let is_object = |t: &Option<String>| t.as_deref() == Some("AWS::S3::Object");
            Selector {
                read_write: s.read_write.clone().unwrap_or_else(|| "All".into()),
                management: s.management.unwrap_or(true),
                data_buckets: s
                    .data
                    .iter()
                    .filter(|(t, _)| is_object(t))
                    .flat_map(|(_, values)| values.iter())
                    .map(|v| {
                        let v = v.strip_prefix("arn:aws:s3:::").unwrap_or(v);
                        v.split('/').next().unwrap_or_default().to_owned()
                    })
                    .filter(|v| !v.is_empty())
                    .collect(),
                other_data: s
                    .data
                    .iter()
                    .filter(|(t, _)| !is_object(t))
                    .map(|(t, values)| {
                        format!(
                            "{}: {}",
                            t.as_deref().unwrap_or("undefined"),
                            values.join(", ")
                        )
                    })
                    .collect(),
            }
        })
        .collect()
}

/// `selectorText`: the trail's events in words.
pub fn selector_text(s: &[Selector]) -> String {
    if s.is_empty() {
        return "All management events, reads and writes (the default).".into();
    }
    let text = s
        .iter()
        .map(|x| {
            let kinds = match x.read_write.as_str() {
                "All" => "reads and writes",
                "ReadOnly" => "reads only",
                _ => "writes only",
            };
            let mut parts = vec![if x.management {
                format!("management events ({kinds})")
            } else {
                "no management events".to_owned()
            }];
            if !x.data_buckets.is_empty() {
                parts.push(format!(
                    "S3 object data events for {}",
                    x.data_buckets.join(", ")
                ));
            }
            parts.extend(x.other_data.iter().cloned());
            parts.join(", ")
        })
        .collect::<Vec<_>>()
        .join("; ");
    let mut chars = text.chars();
    let first: String = chars
        .next()
        .map(|c| c.to_uppercase().collect())
        .unwrap_or_default();
    format!("{first}{}.", chars.as_str())
}

/// What a trail's checks are made of.
pub struct TrailFacts<'a> {
    pub summary: &'a TrailSummary,
    pub status: &'a TrailStatus,
    pub bucket_exists: bool,
    pub results: &'a [NeedResult],
    pub policy_ok: bool,
    pub selectors: &'a [Selector],
    pub validation: bool,
    pub object_count: usize,
}

/// The checks of a trail's page and its verdict.
pub fn trail_checks(f: &TrailFacts) -> (Vec<Check>, String) {
    let bucket = &f.summary.bucket;
    let mut checks = Vec::new();
    checks.push(if f.bucket_exists {
        check("Bucket", "pass", format!("The bucket {bucket} exists."))
    } else {
        check("Bucket", "fail", format!("The bucket {bucket} doesn't exist: CloudTrail has nowhere to deliver. Create it, or point the trail at another bucket."))
    });
    if f.bucket_exists {
        let bucket_arn = format!("arn:aws:s3:::{bucket}/");
        for r in f.results {
            let n = &r.need;
            let what = if n.action == "s3:GetBucketAcl" {
                "read the bucket's ACL".to_owned()
            } else {
                format!(
                    "write files under {}",
                    n.resource.replacen(&bucket_arn, "", 1)
                )
            };
            checks.push(if r.denied {
                check("Bucket policy", "fail", format!("A Deny statement stops cloudtrail.amazonaws.com from {} ({what}).", n.action))
            } else if r.allowed {
                check("Bucket policy", "pass", format!("Lets cloudtrail.amazonaws.com {what} ({}).", n.action))
            } else {
                check("Bucket policy", "fail", format!("Doesn't let cloudtrail.amazonaws.com {what} ({} on {}). On AWS, delivery stops; add the statement below.", n.action, n.resource))
            });
        }
        if !f.policy_ok {
            checks.push(check("Emulator", "info", "The emulator checks the bucket policy only when the trail is created: here files may still arrive."));
        }
    }
    checks.push(if f.summary.logging {
        check("Logging", "pass", "Logging is on.")
    } else {
        let since = f
            .status
            .stop_ms
            .map(|ms| format!(" since {}", utc(&iso_from_millis(ms))))
            .unwrap_or_default();
        check(
            "Logging",
            "fail",
            format!("Logging is off{since}: start it to record events. A new trail starts off."),
        )
    });
    if let Some(err) = &f.summary.latest_delivery_error {
        checks.push(check(
            "Delivery",
            "fail",
            format!("The last delivery failed: {err}."),
        ));
    } else if let Some(at) = &f.summary.latest_delivery {
        checks.push(check(
            "Delivery",
            "pass",
            format!("The newest file arrived at {}.", utc(at)),
        ));
    } else {
        checks.push(check(
            "Delivery",
            "info",
            "Nothing delivered yet: files arrive a few seconds after the calls the trail records.",
        ));
    }
    checks.push(check("Events", "info", selector_text(f.selectors)));
    if f.validation {
        checks.push(check(
            "Validation",
            "info",
            "Log file validation is on, but the emulator delivers no digest files.",
        ));
    }
    let nearly_full = f.object_count * 10 >= BUCKET_OBJECT_LIMIT * 9;
    if f.bucket_exists {
        checks.push(check(
            "Bucket size",
            if nearly_full { "fail" } else { "info" },
            format!(
                "The bucket holds {} of the 1,000 objects the emulator allows in one bucket.{}",
                f.object_count,
                if nearly_full {
                    " Stop logging or empty it: new files will soon be refused."
                } else {
                    ""
                }
            ),
        ));
    }
    let verdict = match checks.iter().find(|c| c.result == "fail") {
        Some(failed) => match failed.step.as_str() {
            "Bucket" => format!("No delivery: the bucket {bucket} doesn't exist."),
            "Bucket policy" => format!(
                "On AWS this trail would deliver nothing: the bucket policy doesn't let CloudTrail write to {bucket}."
            ),
            "Logging" => "Nothing is recorded: logging is off.".to_owned(),
            "Delivery" => format!(
                "Delivery fails: {}.",
                f.summary
                    .latest_delivery_error
                    .as_deref()
                    .unwrap_or("undefined")
            ),
            _ => format!(
                "The bucket is nearly full: {} of {BUCKET_OBJECT_LIMIT} objects.",
                f.object_count
            ),
        },
        None => match &f.summary.latest_delivery {
            Some(at) => format!(
                "Delivering to {bucket}: the newest file arrived at {}.",
                utc(at)
            ),
            None => format!("Ready to deliver to {bucket}: no file yet."),
        },
    };
    (checks, verdict)
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use flate2::{Compression, write::GzEncoder};

    use super::*;
    use crate::domain::model::BasicSelector;

    fn gz(text: &str) -> Vec<u8> {
        let mut e = GzEncoder::new(Vec::new(), Compression::default());
        e.write_all(text.as_bytes()).unwrap();
        e.finish().unwrap()
    }

    #[test]
    fn reads_log_files() {
        let body = gz(
            r#"{"Records":[{"eventTime":"2026-12-08T06:38:24Z","eventName":"PutObject","eventSource":"s3.amazonaws.com","eventCategory":"Data","userIdentity":{"type":"IAMUser","userName":"emulator"}},{"eventName":"X"}]}"#,
        );
        let r = records_of(&body);
        assert_eq!(r.len(), 2);
        assert_eq!(
            (
                r[0].service.as_str(),
                r[0].category.as_str(),
                r[0].user.as_str()
            ),
            ("S3", "Data", "emulator")
        );
        assert_eq!(
            (
                r[1].time.clone(),
                r[1].category.as_str(),
                r[1].user.as_str()
            ),
            (None, "Management", "unknown")
        );
        assert!(records_of(b"not gzip").is_empty());
        assert!(records_of(&gz("[1]")).is_empty());
    }

    #[test]
    fn sorts_the_newest_files_first() {
        let o = |k: &str, ms| ObjectRecord {
            key: Some(k.into()),
            size: Some(1),
            modified_ms: Some(ms),
        };
        let objects = [
            o("AWSLogs/a.json.gz", 1),
            o("AWSLogs/b.json.gz", 1),
            o("AWSLogs/c.json.gz", 5),
            o("other.json.gz", 9),
            o("AWSLogs/d.txt", 9),
        ];
        let keys: Vec<String> = newest_logs(&objects, "AWSLogs/")
            .into_iter()
            .filter_map(|o| o.key)
            .collect();
        assert_eq!(
            keys,
            [
                "AWSLogs/c.json.gz",
                "AWSLogs/b.json.gz",
                "AWSLogs/a.json.gz"
            ]
        );
    }

    #[test]
    fn says_what_a_trail_records() {
        assert_eq!(
            selector_text(&[]),
            "All management events, reads and writes (the default)."
        );
        let s = selectors_of(&SelectorsRecord {
            basic: vec![BasicSelector {
                read_write: Some("WriteOnly".into()),
                management: Some(false),
                data: vec![
                    (
                        Some("AWS::S3::Object".into()),
                        vec!["arn:aws:s3:::b/".into(), "arn:aws:s3:::".into()],
                    ),
                    (
                        Some("AWS::Lambda::Function".into()),
                        vec!["x".into(), "y".into()],
                    ),
                ],
            }],
            advanced: vec![],
        });
        assert_eq!(s[0].data_buckets, ["b"]);
        assert_eq!(
            selector_text(&s),
            "No management events, S3 object data events for b, AWS::Lambda::Function: x, y."
        );
    }
}
