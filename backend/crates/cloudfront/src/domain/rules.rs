//! Pure rules, the same as `web/src/server/cloudfront/distributions.ts`.

use std::{collections::HashMap, sync::LazyLock};

use events::domain::access::{Request, access_of};
use regex::Regex;
use serde_json::{Map, Value, json};
use shared::zod::js_trim;

use super::{
    Access, AccessControl, Behavior, BucketPolicy, Distribution, FunctionUse, Geo, LambdaUse,
    Metrics, Origin, RawBehavior, RawConfig, RawDistribution, RawMetrics, RawOrigin, Tag,
};

pub const CLOUDFRONT: &str = "cloudfront.amazonaws.com";
const GET_OBJECT: &[&str] = &["s3:getobject", "s3:*", "*"];

/// AWS's managed cache policies, by ID.
const MANAGED_POLICIES: &[(&str, &str)] = &[
    ("658327ea-f89d-4fab-a63d-7e88639e58f6", "CachingOptimized"),
    ("4135ea2d-6df8-44a3-9df3-4b5a84be39ad", "CachingDisabled"),
    (
        "b2884449-e4de-46a7-ac36-70bc7f1ddd6d",
        "CachingOptimizedForUncompressedObjects",
    ),
    (
        "83da9c7e-98b4-4e11-a168-04f0df8e2c65",
        "UseOriginCacheControlHeaders",
    ),
    (
        "4cc15a8a-d715-48a4-82b8-cc0b614638fe",
        "UseOriginCacheControlHeaders-QueryStrings",
    ),
];

/// The first line of an AWS message, trimmed.
pub fn first_line(message: &str) -> String {
    js_trim(message.split('\n').next().unwrap_or_default()).to_owned()
}

pub fn distribution_of(d: &RawDistribution, tags: &[Tag]) -> Distribution {
    let c = &d.config;
    Distribution {
        id: d.id.clone(),
        arn: d.arn.clone(),
        domain: d.domain.clone(),
        status: d.status.clone(),
        enabled: c.enabled,
        comment: c.comment.clone(),
        name: tags
            .iter()
            .find(|t| t.key == "Name")
            .map(|t| t.value.clone())
            .unwrap_or_default(),
        aliases: c.aliases.clone(),
        origins: c.origins_quantity,
        price_class: c.price_class.clone(),
    }
}

/// By name (or ID).
pub fn sort_distributions(all: &mut [Distribution]) {
    let key = |d: &Distribution| {
        if d.name.is_empty() {
            d.id.clone()
        } else {
            d.name.clone()
        }
    };
    all.sort_by_key(key);
}

static S3_DOMAIN: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(.+)\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$").expect("a valid pattern")
});

/// The bucket of an S3 origin's domain name, such as `b.s3.us-east-1.amazonaws.com`.
pub fn bucket_of_domain(domain: &str) -> Option<String> {
    let lower = domain.to_lowercase();
    let trimmed = lower.strip_suffix('.').unwrap_or(&lower);
    let plain = trimmed.strip_prefix("dualstack.").unwrap_or(trimmed);
    S3_DOMAIN
        .captures(plain)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_owned())
}

/// The statement that lets one distribution read a bucket through its origin access control.
pub fn bucket_statement(bucket: &str, distribution_arn: &str) -> String {
    let statement = json!({
        "Effect": "Allow",
        "Principal": { "Service": CLOUDFRONT },
        "Action": "s3:GetObject",
        "Resource": format!("arn:aws:s3:::{bucket}/*"),
        "Condition": { "StringEquals": { "AWS:SourceArn": distribution_arn } },
    });
    serde_json::to_string_pretty(&statement).unwrap_or_default()
}

/// The bucket an origin reads, when access to it is evaluated: an S3 origin without a legacy
/// origin access identity.
pub fn checked_bucket(o: &RawOrigin) -> Option<String> {
    let bucket = o.s3.then(|| bucket_of_domain(&o.domain)).flatten()?;
    o.oai.is_empty().then_some(bucket)
}

/// Whether the bucket lets this distribution read: signed with OAC as the CloudFront service,
/// else as anyone.
pub fn bucket_access(policy: &BucketPolicy, bucket: &str, o: &RawOrigin, arn: &str) -> Access {
    let policy = match policy {
        BucketPolicy::Missing => return Access::Missing,
        BucketPolicy::Unreadable => return Access::Unknown,
        BucketPolicy::Text(p) => p.as_deref(),
    };
    let signed = o.oac_id.as_deref().is_some_and(|id| !id.is_empty());
    let account_id = arn.split(':').nth(4).unwrap_or_default();
    let resource = format!(
        "arn:aws:s3:::{bucket}{}/*",
        o.path.as_deref().unwrap_or_default()
    );
    let request = Request {
        resource_arn: &resource,
        rule_arn: if signed { arn } else { "" },
        account_id,
        actions: GET_OBJECT,
        service: Some(if signed { CLOUDFRONT } else { "anonymous" }),
    };
    access_of(policy, &request)
}

/// An origin as the console shows it; `access` is the bucket's answer when it was asked.
pub fn origin_of(
    o: &RawOrigin,
    oac_names: &HashMap<String, String>,
    access: Option<Access>,
    arn: &str,
) -> Origin {
    let bucket = o.s3.then(|| bucket_of_domain(&o.domain)).flatten();
    let oac_id = o.oac_id.clone().filter(|id| !id.is_empty());
    let oai = (!o.oai.is_empty()).then(|| o.oai.clone());
    let access = match (&bucket, &oai) {
        (Some(_), None) => access,
        (Some(_), Some(_)) => Some(Access::Unknown),
        (None, _) => None,
    };
    let statement = match (&bucket, &oac_id, access) {
        (Some(b), Some(_), Some(Access::Refused)) => Some(bucket_statement(b, arn)),
        _ => None,
    };
    Origin {
        id: o.id.clone(),
        domain: o.domain.clone(),
        kind: if o.s3 { "s3" } else { "custom" },
        bucket,
        path: o.path.clone().unwrap_or_default(),
        oac: oac_id.map(|id| AccessControl {
            name: oac_names.get(&id).cloned().unwrap_or_default(),
            id,
        }),
        oai,
        access,
        statement,
    }
}

pub fn behavior_of(b: &RawBehavior, key_group_names: &HashMap<String, String>) -> Behavior {
    let cache_policy = match b.cache_policy_id.as_deref().filter(|id| !id.is_empty()) {
        Some(id) => MANAGED_POLICIES
            .iter()
            .find(|(k, _)| *k == id)
            .map(|(_, name)| (*name).to_owned())
            .unwrap_or_else(|| id.to_owned()),
        None => "Legacy cache settings".to_owned(),
    };
    Behavior {
        path: b.path.clone(),
        origin: b.origin.clone(),
        viewer_protocol: b.viewer_protocol.clone(),
        cache_policy,
        methods: b.methods.clone(),
        functions: b
            .functions
            .iter()
            .map(|(event, arn)| FunctionUse {
                event: event.clone(),
                arn: arn.clone(),
                name: arn.rsplit('/').next().unwrap_or_default().to_owned(),
            })
            .collect(),
        lambdas: b
            .lambdas
            .iter()
            .map(|(event, arn)| LambdaUse {
                event: event.clone(),
                arn: arn.clone(),
            })
            .collect(),
        key_groups: if b.key_groups_enabled {
            b.key_groups
                .iter()
                .map(|id| {
                    key_group_names
                        .get(id)
                        .cloned()
                        .unwrap_or_else(|| id.clone())
                })
                .collect()
        } else {
            vec![]
        },
    }
}

/// Behaviours in the order CloudFront tries them, the default last.
pub fn behaviors_of(c: &RawConfig, key_group_names: &HashMap<String, String>) -> Vec<Behavior> {
    c.behaviors
        .iter()
        .chain(c.default_behavior.as_ref())
        .map(|b| behavior_of(b, key_group_names))
        .collect()
}

pub fn geo_of(c: &RawConfig) -> Geo {
    let kind = match c.geo_type.as_deref() {
        Some(t @ ("whitelist" | "blacklist")) => t.to_owned(),
        _ => "none".to_owned(),
    };
    let mut countries = c.geo_countries.clone();
    countries.sort();
    Geo { kind, countries }
}

/// The last hour: requests (sum) and error rates (average, two decimals).
pub fn metrics_of(m: Option<&RawMetrics>) -> Metrics {
    let Some(m) = m else {
        return Metrics {
            requests: None,
            error_rate4xx: None,
            error_rate5xx: None,
        };
    };
    let sum = |v: &[f64]| (!v.is_empty()).then(|| v.iter().sum::<f64>());
    let mean = |v: &[f64]| {
        (!v.is_empty()).then(|| (v.iter().sum::<f64>() / v.len() as f64 * 100.0).round() / 100.0)
    };
    Metrics {
        requests: sum(&m.requests),
        error_rate4xx: mean(&m.errors4xx),
        error_rate5xx: mean(&m.errors5xx),
    }
}

/// The pairs of a query string, as `URLSearchParams` reads them.
pub fn query_pairs(query: &str) -> Vec<(String, String)> {
    form_urlencoded::parse(query.as_bytes())
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect()
}

/// `const [a, b = ""] = text.split("?")`: the part before the first "?" and the one after it (up
/// to a second "?").
pub fn split_query(text: &str) -> (&str, &str) {
    let mut parts = text.split('?');
    (
        parts.next().unwrap_or_default(),
        parts.next().unwrap_or_default(),
    )
}

/// The viewer event CloudFront's console makes up to test a function.
pub fn function_event(event: &str, method: &str, uri: &str) -> Value {
    let (path, query) = split_query(uri);
    let mut querystring = Map::new();
    for (k, v) in query_pairs(query) {
        querystring.insert(k, json!({ "value": v }));
    }
    let mut out = json!({
        "version": "1.0",
        "context": { "eventType": event },
        "viewer": { "ip": "198.51.100.10" },
        "request": {
            "method": method,
            "uri": path,
            "querystring": querystring,
            "headers": { "host": { "value": "example.cloudfront.net" } },
            "cookies": {},
        },
    });
    if event == "viewer-response" {
        out["response"] =
            json!({ "statusCode": 200, "statusDescription": "OK", "headers": {}, "cookies": {} });
    }
    out
}

static FLOAT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^[+-]?(Infinity|([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?)")
        .expect("a valid pattern")
});

/// JavaScript's `parseFloat`: the longest number at the start, after white space.
pub fn parse_float(text: &str) -> Option<f64> {
    let found = FLOAT.find(js_trim(text))?.as_str();
    let n = match found.trim_start_matches(['+', '-']) {
        "Infinity" => f64::INFINITY,
        digits => digits.parse::<f64>().ok()?,
    };
    Some(if found.starts_with('-') { -n } else { n })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_origins() {
        assert_eq!(
            bucket_of_domain("cfp-main.s3.us-east-1.amazonaws.com").as_deref(),
            Some("cfp-main")
        );
        assert_eq!(bucket_of_domain("example.com"), None);
        let o = RawOrigin {
            id: "main".into(),
            domain: "b.s3.amazonaws.com".into(),
            s3: true,
            oac_id: Some("E1".into()),
            ..Default::default()
        };
        let arn = "arn:aws:cloudfront::000000000000:distribution/E2";
        let allows = format!("{{\"Statement\":[{}]}}", bucket_statement("b", arn));
        let access = bucket_access(&BucketPolicy::Text(Some(allows)), "b", &o, arn);
        assert_eq!(access, Access::Allowed);
        let none = bucket_access(&BucketPolicy::Text(None), "b", &o, arn);
        let origin = origin_of(&o, &HashMap::new(), Some(none), arn);
        assert_eq!(origin.access, Some(Access::Refused));
        assert!(origin.statement.as_deref().is_some_and(|s| {
            s.contains("\"AWS:SourceArn\": \"arn:aws:cloudfront::000000000000:distribution/E2\"")
        }));
        let other = bucket_access(
            &BucketPolicy::Text(Some(format!(
                "{{\"Statement\":[{}]}}",
                bucket_statement("b", "arn:aws:cloudfront::000000000000:distribution/E9")
            ))),
            "b",
            &o,
            arn,
        );
        assert_eq!(other, Access::Refused);
    }

    #[test]
    fn parses_like_javascript() {
        assert_eq!(parse_float("5"), Some(5.0));
        assert_eq!(parse_float(" 12.5% "), Some(12.5));
        assert_eq!(parse_float("1e3x"), Some(1000.0));
        assert_eq!(parse_float("abc"), None);
        assert_eq!(parse_float(""), None);
        assert_eq!(split_query("/a?x=1?y"), ("/a", "x=1"));
        assert_eq!(split_query("/a"), ("/a", ""));
        let e = function_event("viewer-request", "GET", "/a?x=1&y=2&x=3");
        assert_eq!(
            e["request"]["querystring"],
            json!({ "x": { "value": "3" }, "y": { "value": "2" } })
        );
        assert_eq!(
            metrics_of(Some(&RawMetrics {
                requests: vec![1.0, 2.0],
                errors4xx: vec![1.0, 2.0, 2.0],
                errors5xx: vec![]
            }))
            .error_rate4xx,
            Some(1.67)
        );
    }
}
