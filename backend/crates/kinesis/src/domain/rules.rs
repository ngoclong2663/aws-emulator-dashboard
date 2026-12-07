//! Pure rules, unit tested.

use shared::zod::js_trim;

use super::{ReadResult, Record, RecordsPage};

/// GetRecords may answer empty while records wait further on: it is asked again, at most this
/// many times.
pub const MAX_CALLS: usize = 5;

/// A stream's mode as the console writes it.
pub fn stream_mode(mode: Option<&str>) -> String {
    if mode == Some("ON_DEMAND") {
        "on-demand"
    } else {
        "provisioned"
    }
    .to_owned()
}

/// The function's name in a mapping's function ARN (its seventh part), else the ARN.
pub fn function_name(arn: Option<&str>) -> String {
    let arn = arn.unwrap_or_default();
    arn.split(':').nth(6).unwrap_or(arn).to_owned()
}

/// The data as UTF-8 (a leading byte order mark dropped, as `TextDecoder` does), or None.
pub fn text_of(data: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(data).ok()?;
    Some(text.strip_prefix('\u{feff}').unwrap_or(text).to_owned())
}

pub fn record(
    sequence_number: &str,
    partition_key: &str,
    arrived_at: Option<String>,
    data: &[u8],
) -> Record {
    Record {
        sequence_number: sequence_number.to_owned(),
        partition_key: partition_key.to_owned(),
        arrived_at,
        text: text_of(data),
        base64: aws_smithy_types::base64::encode(data),
        bytes: data.len(),
    }
}

/// A read from a position: until `limit` records, the newest record, or the end of a closed
/// shard, in at most [`MAX_CALLS`] calls.
pub struct ReadLoop {
    records: Vec<Record>,
    caught_up: bool,
    child_shards: Vec<String>,
    iterator: Option<String>,
    /// As Kinesis gave it, for the next read.
    last: Option<String>,
    calls: usize,
    done: bool,
}

impl ReadLoop {
    pub fn new(iterator: Option<String>) -> Self {
        Self {
            records: Vec::new(),
            caught_up: false,
            child_shards: Vec::new(),
            last: iterator.clone(),
            iterator: iterator.filter(|i| !i.is_empty()),
            calls: 0,
            done: false,
        }
    }

    /// The iterator to read with next and how many records to ask for; None when done.
    pub fn next(&self, limit: i64) -> Option<(String, i64)> {
        let have = self.records.len() as i64;
        if self.done || self.calls >= MAX_CALLS || have >= limit {
            return None;
        }
        self.iterator.clone().map(|i| (i, limit - have))
    }

    pub fn take(&mut self, page: RecordsPage) {
        self.calls += 1;
        let empty = page.records.is_empty();
        self.records.extend(page.records);
        self.caught_up = page.millis_behind == Some(0);
        self.child_shards = page
            .child_shards
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect();
        self.last = page.next_iterator.clone();
        self.iterator = page.next_iterator.filter(|i| !i.is_empty());
        if self.caught_up && empty {
            self.done = true;
        }
    }

    pub fn finish(self) -> ReadResult {
        let ended = self.iterator.is_none();
        let mut child_shards = if ended { self.child_shards } else { vec![] };
        child_shards.sort();
        ReadResult {
            records: self.records,
            caught_up: self.caught_up || ended,
            ended,
            child_shards,
            next_iterator: self.last,
        }
    }
}

fn number(text: &str) -> Option<i64> {
    text.parse().ok()
}

/// Days from 1970-01-01 to a date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Milliseconds since the epoch of an ISO 8601 date and time with seconds and a `Z` or an offset
/// (as the request's check accepts), as JavaScript's `new Date()` reads it: digits after the
/// milliseconds are dropped.
pub fn timestamp_millis(text: &str) -> Option<i64> {
    let text = js_trim(text);
    let (date, time) = text.split_once('T')?;
    let mut d = date.split('-');
    let (y, m, day) = (number(d.next()?)?, number(d.next()?)?, number(d.next()?)?);
    let (clock, offset_minutes) = if let Some(clock) = time.strip_suffix('Z') {
        (clock, 0)
    } else {
        let at = time.rfind(['+', '-'])?;
        let (clock, offset) = time.split_at(at);
        let sign = if offset.starts_with('-') { -1 } else { 1 };
        let (h, mm) = offset[1..].split_once(':')?;
        (clock, sign * (number(h)? * 60 + number(mm)?))
    };
    let (hms, fraction) = clock.split_once('.').unwrap_or((clock, ""));
    let mut t = hms.split(':');
    let (h, mi, s) = (number(t.next()?)?, number(t.next()?)?, number(t.next()?)?);
    let millis = format!("{fraction:0<3}");
    let millis = number(millis.get(..3)?)?;
    let seconds = days_from_civil(y, m, day) * 86_400 + h * 3600 + mi * 60 + s;
    Some((seconds - offset_minutes * 60) * 1000 + millis)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(records: usize, millis_behind: i64, next: Option<&str>) -> RecordsPage {
        RecordsPage {
            records: (0..records)
                .map(|i| record(&i.to_string(), "p", None, b"x"))
                .collect(),
            millis_behind: Some(millis_behind),
            child_shards: vec!["shardId-2".into(), "shardId-1".into()],
            next_iterator: next.map(str::to_owned),
        }
    }

    #[test]
    fn reads_until_caught_up() {
        // Empty answers while records wait further on: asked again.
        let mut read = ReadLoop::new(Some("i0".into()));
        read.take(page(0, 5000, Some("i1")));
        assert_eq!(read.next(10), Some(("i1".into(), 10)));
        read.take(page(3, 0, Some("i2")));
        // Caught up with records: one more look.
        assert_eq!(read.next(10), Some(("i2".into(), 7)));
        read.take(page(0, 0, Some("i3")));
        assert_eq!(read.next(10), None);
        let r = read.finish();
        assert_eq!((r.records.len(), r.caught_up, r.ended), (3, true, false));
        assert!(r.child_shards.is_empty());
        assert_eq!(r.next_iterator.as_deref(), Some("i3"));
    }

    #[test]
    fn stops_at_the_limit_and_after_five_calls() {
        let mut read = ReadLoop::new(Some("i".into()));
        read.take(page(2, 100, Some("i")));
        assert_eq!(read.next(2), None);
        assert!(!read.finish().caught_up);
        let mut read = ReadLoop::new(Some("i".into()));
        for _ in 0..MAX_CALLS {
            assert!(read.next(10).is_some());
            read.take(page(0, 100, Some("i")));
        }
        assert_eq!(read.next(10), None);
        let r = read.finish();
        assert_eq!((r.caught_up, r.ended), (false, false));
    }

    #[test]
    fn a_closed_shard_ends_with_its_children() {
        let mut read = ReadLoop::new(Some("i".into()));
        read.take(page(1, 100, None));
        assert_eq!(read.next(10), None);
        let r = read.finish();
        assert_eq!((r.caught_up, r.ended), (true, true));
        assert_eq!(r.child_shards, ["shardId-1", "shardId-2"]);
        assert_eq!(r.next_iterator, None);
        let r = ReadLoop::new(None).finish();
        assert_eq!((r.records.len(), r.caught_up, r.ended), (0, true, true));
        assert!(ReadLoop::new(Some(String::new())).next(1).is_none());
    }

    #[test]
    fn decodes_records() {
        let r = record("1", "p", None, "h\u{e9}".as_bytes());
        assert_eq!(
            (r.text.as_deref(), r.base64.as_str(), r.bytes),
            (Some("h\u{e9}"), "aMOp", 3)
        );
        assert_eq!(record("1", "p", None, &[0xff, 0x00]).text, None);
        assert_eq!(text_of(b"\xef\xbb\xbfa").as_deref(), Some("a"));
        assert_eq!(stream_mode(Some("ON_DEMAND")), "on-demand");
        assert_eq!(stream_mode(None), "provisioned");
        assert_eq!(
            function_name(Some("arn:aws:lambda:us-east-1:000000000000:function:f")),
            "f"
        );
        assert_eq!(function_name(Some("f")), "f");
        assert_eq!(function_name(None), "");
    }

    #[test]
    fn reads_times_as_javascript() {
        assert_eq!(timestamp_millis("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(
            timestamp_millis("2026-12-07T10:00:00Z"),
            Some(1_796_637_600_000)
        );
        assert_eq!(
            timestamp_millis("2026-12-07T17:00:00+07:00"),
            Some(1_796_637_600_000)
        );
        assert_eq!(
            timestamp_millis("2026-12-07T09:30:00.5-00:30"),
            Some(1_796_637_600_500)
        );
        assert_eq!(
            timestamp_millis("2024-02-29T00:00:00.123456Z"),
            Some(1_709_164_800_123)
        );
        assert_eq!(timestamp_millis("2026-12-07"), None);
    }
}
