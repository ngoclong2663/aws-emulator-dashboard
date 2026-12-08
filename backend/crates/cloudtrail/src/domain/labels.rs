//! Names the console shows, the links it makes, and times as JavaScript reads and writes them.

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};

const SERVICE_LABELS: &[(&str, &str)] = &[
    ("s3", "S3"),
    ("sqs", "SQS"),
    ("sns", "SNS"),
    ("dynamodb", "DynamoDB"),
    ("iam", "IAM"),
    ("sts", "STS"),
    ("lambda", "Lambda"),
    ("ec2", "EC2"),
    ("elasticloadbalancing", "ELB"),
    ("autoscaling", "Auto Scaling"),
    ("rds", "RDS"),
    ("elasticache", "ElastiCache"),
    ("events", "EventBridge"),
    ("scheduler", "EventBridge Scheduler"),
    ("logs", "CloudWatch Logs"),
    ("monitoring", "CloudWatch"),
    ("ssm", "Systems Manager"),
    ("secretsmanager", "Secrets Manager"),
    ("kms", "KMS"),
    ("kinesis", "Kinesis"),
    ("states", "Step Functions"),
    ("cognito-idp", "Cognito user pools"),
    ("cognito-identity", "Cognito identity pools"),
    ("apigateway", "API Gateway"),
    ("cloudfront", "CloudFront"),
    ("route53", "Route 53"),
    ("cloudtrail", "CloudTrail"),
    ("config", "Config"),
    ("elasticfilesystem", "EFS"),
    ("tagging", "Resource Groups Tagging"),
];

/// `serviceOf`: "sqs.amazonaws.com" → "SQS"; an unknown service keeps its short name.
pub fn service_of(source: &str) -> String {
    let short = source.strip_suffix(".amazonaws.com").unwrap_or(source);
    SERVICE_LABELS
        .iter()
        .find(|(k, _)| *k == short)
        .map_or_else(|| short.to_owned(), |(_, v)| (*v).to_owned())
}

/// `eventSourceOf`: "sqs" → "sqs.amazonaws.com"; a full event source is kept (in lower case).
pub fn event_source_of(service: &str) -> String {
    let lower = service.to_lowercase();
    if service.contains('.') {
        lower
    } else {
        format!("{lower}.amazonaws.com")
    }
}

/// What `encodeURIComponent` leaves as it is.
const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

/// JavaScript's `encodeURIComponent`.
pub fn encode_uri_component(text: &str) -> String {
    utf8_percent_encode(text, COMPONENT).to_string()
}

/// `hrefOf` of `web/src/features/tags/lib/labels.ts`, for the kinds an event names.
pub fn tagged_href(service: &str, kind: &str, id: &str, arn: &str) -> Option<String> {
    let enc = encode_uri_component;
    Some(match (service, kind) {
        ("s3", "bucket") => format!("/s3/{}", enc(id)),
        ("sqs", "queue") => format!("/sqs/{}", enc(id)),
        ("dynamodb", "table") => format!("/dynamodb/{}", enc(id)),
        ("ec2", "instance") => format!("/ec2/instances/{}", enc(id)),
        ("lambda", "function") => format!("/lambda/functions/view?name={}", enc(id)),
        ("ssm", "parameter") => format!("/ssm/parameter?name={}", enc(id)),
        ("iam", "role") => format!("/iam/roles/{}", enc(id)),
        ("iam", "user") => format!("/iam/users/{}", enc(id)),
        ("sns", "topic") => format!("/sns/topic?arn={}", enc(arn)),
        ("cloudtrail", "trail") => format!("/cloudtrail/trail?name={}", enc(id)),
        _ => return None,
    })
}

static UTC_END: std::sync::LazyLock<regex::Regex> =
    std::sync::LazyLock::new(|| regex::Regex::new(r"(\.[0-9]+)?Z$").expect("a valid pattern"));

/// `utc`: "2026-12-08 06:50:59 UTC", a time inside a sentence.
pub fn utc(iso_text: &str) -> String {
    let t = iso_text.replacen('T', " ", 1);
    UTC_END.replacen(&t, 1, " UTC").into_owned()
}

/// Days since 1970-01-01 of a civil date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn digits(text: &str, len: usize) -> Option<i64> {
    (text.len() == len && text.bytes().all(|b| b.is_ascii_digit()))
        .then(|| text.parse().ok())
        .flatten()
}

/// `Date.parse` for the forms of ISO 8601 that JavaScript reads: `YYYY`, `YYYY-MM`, `YYYY-MM-DD`
/// (UTC), with `THH:mm`, `:ss` and a fraction, and `Z` or `±HH:mm`. A time without a zone is read
/// as UTC (JavaScript reads it in the server's time zone; the console always sends `Z`). None for
/// anything else: JavaScript's NaN.
pub fn date_millis(text: &str) -> Option<i64> {
    let (date, time) = match text.split_once(['T', ' ']) {
        Some((d, t)) => (d, Some(t)),
        None => (text, None),
    };
    let mut parts = date.split('-');
    let y = digits(parts.next()?, 4)?;
    let m = parts.next().map_or(Some(1), |p| digits(p, 2))?;
    let d = parts.next().map_or(Some(1), |p| digits(p, 2))?;
    // JavaScript takes any day up to 31 and rolls it over: February 30 is March 2.
    if parts.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let mut millis = days_from_civil(y, m, d) * 86_400_000;
    let Some(time) = time else {
        return Some(millis);
    };
    let (clock, offset) = if let Some(clock) = time.strip_suffix('Z') {
        (clock, 0)
    } else if let Some(at) = time.rfind(['+', '-']) {
        let (clock, zone) = time.split_at(at);
        let zone_digits = zone[1..].replace(':', "");
        let (h, mm) = zone_digits.split_at_checked(2)?;
        let (h, mm) = (digits(h, 2)?, digits(mm, 2)?);
        if h > 23 || mm > 59 {
            return None;
        }
        let minutes = h * 60 + mm;
        (
            clock,
            if zone.starts_with('-') {
                -minutes
            } else {
                minutes
            },
        )
    } else {
        (time, 0)
    };
    let (hms, fraction) = match clock.split_once('.') {
        Some((hms, f)) => (hms, Some(f)),
        None => (clock, None),
    };
    let mut t = hms.split(':');
    let h = digits(t.next()?, 2)?;
    let mi = digits(t.next()?, 2)?;
    let s = t.next().map_or(Some(0), |p| digits(p, 2))?;
    if t.next().is_some() || mi > 59 || s > 59 || h > 24 || (h == 24 && (mi > 0 || s > 0)) {
        return None;
    }
    let ms = match fraction {
        None => 0,
        Some(f) if !f.is_empty() && f.bytes().all(|b| b.is_ascii_digit()) => {
            let three: String = f.chars().chain("000".chars()).take(3).collect();
            three.parse().ok()?
        }
        Some(_) => return None,
    };
    if fraction.is_some() && hms.matches(':').count() != 2 {
        return None;
    }
    millis += ((h * 60 + mi) * 60 + s) * 1000 + ms - offset * 60_000;
    Some(millis)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_services() {
        assert_eq!(service_of("sqs.amazonaws.com"), "SQS");
        assert_eq!(
            service_of("cognito-idp.amazonaws.com"),
            "Cognito user pools"
        );
        assert_eq!(service_of("odd.amazonaws.com"), "odd");
        assert_eq!(service_of(""), "");
        assert_eq!(event_source_of("SQS"), "sqs.amazonaws.com");
        assert_eq!(event_source_of("S3.amazonaws.com"), "s3.amazonaws.com");
    }

    #[test]
    fn encodes_as_javascript() {
        assert_eq!(
            encode_uri_component("a b/c?d=é!~*'()_-."),
            "a%20b%2Fc%3Fd%3D%C3%A9!~*'()_-."
        );
        assert_eq!(
            tagged_href("sns", "topic", "t", "arn:aws:sns:us-east-1:1:t").as_deref(),
            Some("/sns/topic?arn=arn%3Aaws%3Asns%3Aus-east-1%3A1%3At")
        );
        assert_eq!(tagged_href("x", "y", "z", ""), None);
    }

    #[test]
    fn writes_times_in_sentences() {
        assert_eq!(utc("2026-12-08T06:50:59.123Z"), "2026-12-08 06:50:59 UTC");
        assert_eq!(utc("2026-12-08T06:50:59Z"), "2026-12-08 06:50:59 UTC");
        assert_eq!(utc("x"), "x");
    }

    #[test]
    fn parses_dates_as_javascript() {
        assert_eq!(date_millis("1970-01-01T00:00:01Z"), Some(1000));
        assert_eq!(date_millis("1970-01-01T00:00:01.5Z"), Some(1500));
        assert_eq!(date_millis("1970-01-02"), Some(86_400_000));
        assert_eq!(date_millis("1970-01-01T01:00:00+01:00"), Some(0));
        assert_eq!(date_millis("1970-01-01T00:00"), Some(0));
        assert_eq!(date_millis("1970"), Some(0));
        assert_eq!(
            date_millis("2026-12-08T06:38:24.123456Z"),
            Some(1_796_711_904_123)
        );
        assert_eq!(date_millis("2026-02-30"), Some(1_772_409_600_000));
        assert_eq!(date_millis("1970-01-01 00:00:00Z"), Some(0));
        assert_eq!(
            date_millis("2026-12-08T10:00:00+0100"),
            Some(1_796_720_400_000)
        );
        assert_eq!(date_millis("1970-01-01T24:00:00Z"), Some(86_400_000));
        for bad in [
            "",
            "x",
            "2026-13-01",
            "2026-02-32",
            "2026-12-08T25:00Z",
            "1970-01-01T00:00:01.Z",
        ] {
            assert_eq!(date_millis(bad), None, "{bad}");
        }
    }
}
