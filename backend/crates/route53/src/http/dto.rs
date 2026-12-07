//! The checks of `web/src/features/route53/schemas/route53-schemas.ts`, with the same messages.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim, length},
};

use crate::domain::{AliasInput, ChangeInput, HealthCheckInput, RecordInput, TestInput};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static ZONE_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^Z[A-Z0-9]{1,32}$"));
static HEALTH_CHECK_ID: LazyLock<Regex> =
    LazyLock::new(|| re(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"));
/// A DNS name, with or without its trailing dot; "*" only as the first label.
static DNS_NAME: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^(\*\.)?([A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?\.)*[A-Za-z0-9_](?:[A-Za-z0-9_-]{0,61}[A-Za-z0-9_])?\.?$",
    )
});
/// An alias target's DNS name; the emulator names a distribution or load balancer 127.0.0.1:<port>.
static ALIAS_NAME: LazyLock<Regex> =
    LazyLock::new(|| re(r"^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,252})(:[0-9]{1,5})?\.?$"));
static IPV4: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])$",
    )
});
static IPV6: LazyLock<Regex> = LazyLock::new(|| re(r"^[0-9A-Fa-f:.]{2,45}$"));
static REGION: LazyLock<Regex> = LazyLock::new(|| re(r"^[a-z]{2}(-[a-z]+)+-[0-9]$"));
static COUNTRY: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Z]{2}$"));
static LOCATION: LazyLock<Regex> =
    LazyLock::new(|| re(r"^(\*|[A-Z]{2}|US-[A-Z]{2}|continent (AF|AN|AS|EU|NA|OC|SA))$"));
static CHECK_PATH: LazyLock<Regex> = LazyLock::new(|| re(r"^/\S{0,254}$"));

const RECORD_TYPES: &[&str] = &["A", "AAAA", "CNAME", "MX", "TXT", "NS", "SRV", "CAA", "PTR"];
const TEST_TYPES: &[&str] = &[
    "A", "AAAA", "CNAME", "MX", "TXT", "NS", "SOA", "SRV", "CAA", "PTR",
];
const POLICIES: &[&str] = &[
    "simple",
    "weighted",
    "failover",
    "latency",
    "geolocation",
    "multivalue",
];

const NOT_ZONE: &str = "Not a hosted zone ID";
const NOT_CHECK: &str = "Not a health check ID";
const NOT_REGION: &str = "A Region, such as eu-central-1";

/// A string with a pattern, not trimmed.
fn matching(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    pattern: &Regex,
    message: &str,
) -> Option<String> {
    let found = issues.string(m, field)?;
    issues.check(pattern.is_match(&found), field, message);
    Some(found)
}

fn opt_matching(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    pattern: &Regex,
    message: &str,
) -> Option<String> {
    m.get(field)?;
    matching(issues, m, field, pattern, message)
}

/// `dnsName`: trimmed, then checked.
fn dns_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    let found = js_trim(&issues.string(m, field)?).to_owned();
    issues.check(length(&found) >= 1, field, "Enter a name");
    issues.check(length(&found) <= 254, field, "At most 253 characters");
    let message = "Letters, digits, hyphens and dots, such as www.example.com";
    issues.check(DNS_NAME.is_match(&found), field, message);
    Some(found)
}

fn opt_int_between(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    min: (i64, &str),
    max: (i64, &str),
) -> Option<i64> {
    let n = issues.opt_int(m, field)?;
    issues.check(n >= min.0, field, min.1);
    issues.check(n <= max.0, field, max.1);
    Some(n)
}

pub fn zone_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let id = matching(&mut issues, m, "id", &ZONE_ID, NOT_ZONE);
    issues.finish()?;
    Ok(id.unwrap_or_default())
}

pub fn health_check_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let id = matching(&mut issues, m, "id", &HEALTH_CHECK_ID, NOT_CHECK);
    issues.finish()?;
    Ok(id.unwrap_or_default())
}

pub fn test(body: Option<&Value>) -> Result<TestInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let zone_id = matching(&mut issues, m, "zoneId", &ZONE_ID, NOT_ZONE);
    let name = dns_name(&mut issues, m, "name");
    let kind = issues.one_of(m, "type", TEST_TYPES);
    let country = opt_matching(
        &mut issues,
        m,
        "country",
        &COUNTRY,
        "Two capital letters, such as DE",
    );
    let region = opt_matching(&mut issues, m, "region", &REGION, NOT_REGION);
    issues.finish()?;
    Ok(TestInput {
        zone_id: zone_id.unwrap_or_default(),
        name: name.unwrap_or_default(),
        kind: kind.unwrap_or_default(),
        country,
        region,
    })
}

/// A list of strings, each checked (and maybe trimmed) by `check`; a missing list is empty.
fn strings(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    check: impl Fn(&mut Issues, &str) -> String,
) -> Vec<String> {
    match m.get(field) {
        None => vec![],
        Some(Value::Array(items)) => {
            let mut found = Vec::new();
            for item in items {
                match item {
                    Value::String(s) => found.push(check(issues, s)),
                    other => issues.fatal(field, zod::expected("string", Some(other))),
                }
            }
            found
        }
        other => {
            issues.fatal(field, zod::expected("array", other));
            vec![]
        }
    }
}

fn alias(m: &Map<String, Value>) -> (Issues, AliasInput) {
    let mut issues = Issues::default();
    let dns_name = issues.string(m, "dnsName").map(|s| js_trim(&s).to_owned());
    if let Some(d) = &dns_name {
        issues.check(length(d) >= 1, "dnsName", "Choose a target");
        issues.check(length(d) <= 254, "dnsName", "At most 253 characters");
        let message = "A DNS name, such as d111111abcdef8.cloudfront.net";
        issues.check(ALIAS_NAME.is_match(d), "dnsName", message);
    }
    let zone_id = matching(&mut issues, m, "zoneId", &ZONE_ID, NOT_ZONE);
    let evaluate_health = match m.get("evaluateHealth") {
        None => Some(false),
        Some(_) => issues.boolean(m, "evaluateHealth"),
    };
    let found = AliasInput {
        dns_name: dns_name.unwrap_or_default(),
        zone_id: zone_id.unwrap_or_default(),
        evaluate_health: evaluate_health.unwrap_or_default(),
    };
    (issues, found)
}

/// `recordSchema`: its fields, then (without a type error) its refinements.
fn record(m: &Map<String, Value>) -> (Issues, RecordInput) {
    let mut issues = Issues::default();
    let name = dns_name(&mut issues, m, "name");
    let kind = issues.one_of(m, "type", RECORD_TYPES);
    let ttl = opt_int_between(
        &mut issues,
        m,
        "ttl",
        (0, "At least 0"),
        (2_147_483_647, "Too large"),
    );
    let values = strings(&mut issues, m, "values", |issues, v| {
        let v = js_trim(v).to_owned();
        issues.check(length(&v) >= 1, "values", "Enter a value");
        issues.check(length(&v) <= 4000, "values", "At most 4,000 characters");
        v
    });
    if matches!(m.get("values"), Some(Value::Array(_))) {
        issues.check(values.len() <= 100, "values", "At most 100 values");
    }
    let alias = match m.get("alias") {
        None => None,
        Some(Value::Object(a)) => {
            let (inner, found) = alias(a);
            issues.nest("alias", inner);
            Some(found)
        }
        other => {
            issues.fatal("alias", zod::expected("object", other));
            None
        }
    };
    let policy = match m.get("policy") {
        None => Some("simple".to_owned()),
        Some(_) => issues.one_of(m, "policy", POLICIES),
    };
    let set_id = issues
        .opt_string(m, "setId")
        .map(|s| js_trim(&s).to_owned());
    if let Some(s) = &set_id {
        issues.check(length(s) >= 1, "setId", "Enter a record ID");
        issues.check(length(s) <= 128, "setId", "At most 128 characters");
    }
    let weight = opt_int_between(&mut issues, m, "weight", (0, "0 to 255"), (255, "0 to 255"));
    let region = opt_matching(&mut issues, m, "region", &REGION, NOT_REGION);
    let failover = match m.get("failover") {
        None => None,
        Some(_) => issues.one_of(m, "failover", &["PRIMARY", "SECONDARY"]),
    };
    let message =
        "A country (DE), a US state (US-CA), a continent (continent EU) or * for the default";
    let location = opt_matching(&mut issues, m, "location", &LOCATION, message);
    let health_check_id =
        opt_matching(&mut issues, m, "healthCheckId", &HEALTH_CHECK_ID, NOT_CHECK);
    let r = RecordInput {
        name: name.unwrap_or_default(),
        kind: kind.unwrap_or_default(),
        ttl,
        values,
        alias,
        policy: policy.unwrap_or_default(),
        set_id,
        weight,
        region,
        failover,
        location,
        health_check_id,
    };
    if !issues.aborted() {
        refine_record(&mut issues, &r);
    }
    (issues, r)
}

fn refine_record(issues: &mut Issues, r: &RecordInput) {
    let aliased = r.alias.is_some();
    let truthy = |s: &Option<String>| s.as_deref().is_some_and(|s| !s.is_empty());
    let message = "Enter at least one value, or choose an alias target";
    issues.check(aliased || !r.values.is_empty(), "values", message);
    issues.check(
        !aliased || r.values.is_empty(),
        "values",
        "An alias has no values of its own",
    );
    issues.check(aliased || r.ttl.is_some(), "ttl", "Enter a TTL");
    let no_alias = matches!(r.kind.as_str(), "MX" | "NS" | "SRV" | "PTR" | "CAA");
    issues.check(
        !aliased || !no_alias,
        "type",
        "An alias can be A, AAAA, CNAME or TXT",
    );
    let message = "An A record holds IPv4 addresses, such as 192.0.2.1";
    issues.check(
        r.kind != "A" || r.values.iter().all(|v| IPV4.is_match(v)),
        "values",
        message,
    );
    let ipv6 = |v: &String| IPV6.is_match(v) && v.contains(':');
    let message = "An AAAA record holds IPv6 addresses, such as 2001:db8::1";
    issues.check(
        r.kind != "AAAA" || r.values.iter().all(ipv6),
        "values",
        message,
    );
    issues.check(
        r.kind != "CNAME" || r.values.len() <= 1,
        "values",
        "A CNAME holds one name",
    );
    let simple = r.policy == "simple";
    let message = "Records with a routing policy need a record ID";
    issues.check(simple || truthy(&r.set_id), "setId", message);
    issues.check(
        !simple || !truthy(&r.set_id),
        "setId",
        "A simple record has no record ID",
    );
    issues.check(
        r.policy != "weighted" || r.weight.is_some(),
        "weight",
        "Enter a weight",
    );
    issues.check(
        r.policy != "latency" || truthy(&r.region),
        "region",
        "Choose a Region",
    );
    let message = "Choose primary or secondary";
    issues.check(
        r.policy != "failover" || truthy(&r.failover),
        "failover",
        message,
    );
    issues.check(
        r.policy != "geolocation" || truthy(&r.location),
        "location",
        "Choose a location",
    );
    let message = "A multivalue answer record can't be an alias";
    issues.check(r.policy != "multivalue" || !aliased, "alias", message);
}

fn opt_record(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<RecordInput> {
    match m.get(field) {
        None => None,
        Some(Value::Object(r)) => {
            let (inner, found) = record(r);
            issues.nest(field, inner);
            Some(found)
        }
        other => {
            issues.fatal(field, zod::expected("object", other));
            None
        }
    }
}

/// `changeSchema`: the old record out and the new one in.
pub fn change(body: Option<&Value>) -> Result<ChangeInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let zone_id = matching(&mut issues, m, "zoneId", &ZONE_ID, NOT_ZONE);
    let remove = opt_record(&mut issues, m, "remove");
    let put = opt_record(&mut issues, m, "put");
    if !issues.aborted() && remove.is_none() && put.is_none() {
        issues.form("Nothing to change");
    }
    issues.finish()?;
    Ok(ChangeInput {
        zone_id: zone_id.unwrap_or_default(),
        remove,
        put,
    })
}

/// `healthCheckCreateSchema`.
pub fn health_check(body: Option<&Value>) -> Result<HealthCheckInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = issues.opt_string(m, "name").map(|s| js_trim(&s).to_owned());
    if let Some(n) = &name {
        issues.check(length(n) <= 255, "name", "At most 255 characters");
    }
    let kind = issues.one_of(m, "type", &["HTTP", "HTTPS", "TCP", "CALCULATED"]);
    let ip = issues.opt_string(m, "ip").map(|s| js_trim(&s).to_owned());
    if let Some(ip) = &ip {
        issues.check(
            IPV4.is_match(ip),
            "ip",
            "An IPv4 address, such as 192.0.2.1",
        );
    }
    let domain = match m.get("domain") {
        None => None,
        Some(_) => dns_name(&mut issues, m, "domain"),
    };
    let port = opt_int_between(
        &mut issues,
        m,
        "port",
        (1, "1 to 65535"),
        (65535, "1 to 65535"),
    );
    let path = issues.opt_string(m, "path").map(|s| js_trim(&s).to_owned());
    if let Some(p) = &path {
        issues.check(
            CHECK_PATH.is_match(p),
            "path",
            "Starts with /, such as /health",
        );
    }
    let interval = match m.get("interval") {
        None => Some(30),
        Some(v) => match v.as_f64() {
            Some(n) if n == 10.0 || n == 30.0 => Some(n as i64),
            _ => {
                issues.fatal("interval", "Invalid input");
                None
            }
        },
    };
    let failure_threshold = match m.get("failureThreshold") {
        None => Some(3),
        Some(_) => opt_int_between(
            &mut issues,
            m,
            "failureThreshold",
            (1, "1 to 10"),
            (10, "1 to 10"),
        ),
    };
    let children = strings(&mut issues, m, "children", |issues, s| {
        issues.check(HEALTH_CHECK_ID.is_match(s), "children", NOT_CHECK);
        s.to_owned()
    });
    if matches!(m.get("children"), Some(Value::Array(_))) {
        issues.check(children.len() <= 256, "children", "At most 256");
    }
    let health_threshold = opt_int_between(
        &mut issues,
        m,
        "healthThreshold",
        (0, "At least 0"),
        (256, "At most 256"),
    );
    let inverted = match m.get("inverted") {
        None => Some(false),
        Some(_) => issues.boolean(m, "inverted"),
    };
    let h = HealthCheckInput {
        name,
        kind: kind.unwrap_or_default(),
        ip,
        domain,
        port,
        path,
        interval: interval.unwrap_or(30),
        failure_threshold: failure_threshold.unwrap_or(3),
        children,
        health_threshold,
        inverted: inverted.unwrap_or_default(),
    };
    if !issues.aborted() {
        let calculated = h.kind == "CALCULATED";
        let truthy = |s: &Option<String>| s.as_deref().is_some_and(|s| !s.is_empty());
        let message = "Enter an IP address or a domain name";
        issues.check(
            calculated || truthy(&h.ip) || truthy(&h.domain),
            "ip",
            message,
        );
        let message = "Choose at least one health check";
        issues.check(!calculated || !h.children.is_empty(), "children", message);
        let within = h.health_threshold.unwrap_or(0) <= h.children.len() as i64;
        let message = "At most the number of checks chosen";
        issues.check(!calculated || within, "healthThreshold", message);
        issues.check(
            h.kind != "TCP" || !truthy(&h.path),
            "path",
            "A TCP check has no path",
        );
    }
    issues.finish()?;
    Ok(h)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn refusal(e: AppError) -> (String, Value) {
        (e.message, *e.details.unwrap_or_default())
    }

    #[test]
    fn refuses_as_zod() {
        let ch = |v: Value| refusal(change(Some(&v)).expect_err("refused"));
        assert_eq!(
            ch(json!({ "zoneId": "Z1" })),
            (
                "Nothing to change".into(),
                json!({ "fields": {}, "form": ["Nothing to change"] })
            )
        );
        assert_eq!(
            ch(json!({ "zoneId": "Z1", "put": { "name": "a.example", "type": "A", "values": ["1.2.3.4", "x"], "policy": "weighted" } })).1,
            json!({ "fields": { "put": [
                "Enter a TTL",
                "An A record holds IPv4 addresses, such as 192.0.2.1",
                "Records with a routing policy need a record ID",
                "Enter a weight",
            ] } })
        );
        assert_eq!(
            ch(json!({ "zoneId": "z", "put": { "name": "", "type": "TXT2" } })).1,
            json!({ "fields": {
                "zoneId": ["Not a hosted zone ID"],
                "put": ["Enter a name", "Letters, digits, hyphens and dots, such as www.example.com", "Invalid option: expected one of \"A\"|\"AAAA\"|\"CNAME\"|\"MX\"|\"TXT\"|\"NS\"|\"SRV\"|\"CAA\"|\"PTR\""],
            } })
        );
        assert_eq!(
            ch(json!({ "zoneId": "Z1", "put": { "name": "a.example", "type": "MX", "alias": { "dnsName": "x.example", "zoneId": "Z2" }, "policy": "multivalue", "setId": "m" } })).1,
            json!({ "fields": { "put": ["An alias can be A, AAAA, CNAME or TXT", "A multivalue answer record can't be an alias"] } })
        );
        let hc = |v: Value| refusal(health_check(Some(&v)).expect_err("refused")).1;
        assert_eq!(
            hc(json!({ "type": "HTTP", "interval": 20 })),
            json!({ "fields": { "interval": ["Invalid input"] } })
        );
        assert_eq!(
            hc(json!({ "type": "CALCULATED", "healthThreshold": 2 })),
            json!({ "fields": { "children": ["Choose at least one health check"], "healthThreshold": ["At most the number of checks chosen"] } })
        );
        assert_eq!(
            hc(json!({ "type": "TCP", "ip": " 10.0.0.1 ", "path": "/x" })),
            json!({ "fields": { "path": ["A TCP check has no path"] } })
        );
        let ok = health_check(Some(&json!({ "type": "HTTPS", "domain": " Example.com " })))
            .expect("accepted");
        assert_eq!(
            (ok.domain.as_deref(), ok.interval, ok.failure_threshold),
            (Some("Example.com"), 30, 3)
        );
        assert_eq!(
            refusal(
                test(Some(
                    &json!({ "zoneId": "Z1", "name": "a.example", "type": "A", "country": "de" })
                ))
                .expect_err("refused")
            )
            .1,
            json!({ "fields": { "country": ["Two capital letters, such as DE"] } })
        );
    }
}
