//! Pure rules, the same as `web/src/server/route53/shared.ts` and `zones.ts`.

use std::sync::LazyLock;

use regex::Regex;
use shared::zod::js_trim;

use super::{
    Alias, AliasTarget, Policy, RawBalancer, RawDistribution, RawRecord, RawZone, Record,
    RecordInput, Zone,
};

/// The hosted zone every CloudFront distribution's alias names.
pub const CLOUDFRONT_ZONE_ID: &str = "Z2FDTNDATAQYW2";

/// JavaScript's `encodeURIComponent`.
pub fn encode_component(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
            out.push(char::from(b));
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

static ESCAPE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\(\d{3})").expect("a valid pattern"));

/// `parseInt(code, 8)`: the leading octal digits; NaN (char 0) when there are none.
fn octal_char(code: &str) -> char {
    let digits: String = code
        .chars()
        .take_while(|c| ('0'..='7').contains(c))
        .collect();
    let n = u32::from_str_radix(&digits, 8).unwrap_or(0);
    char::from_u32(n).unwrap_or('\0')
}

/// Route 53 escapes "*" and other characters as \NNN (octal); names lose their trailing dot and
/// are lowercase.
pub fn plain_name(name: Option<&str>) -> String {
    let name = name.unwrap_or_default();
    let unescaped = ESCAPE.replace_all(name, |c: &regex::Captures| octal_char(&c[1]).to_string());
    let trimmed = unescaped.strip_suffix('.').unwrap_or(&unescaped);
    trimmed.to_lowercase()
}

pub fn plain_zone_id(id: &str) -> String {
    id.strip_prefix("/hostedzone/").unwrap_or(id).to_owned()
}

static BETWEEN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\]\s*,\s*\[").expect("a valid pattern"));

/// "[RRSet of type CNAME … is not permitted at apex …]" → the sentence inside.
pub fn change_message(message: &str) -> String {
    let message = js_trim(message);
    let inner = message
        .strip_prefix('[')
        .and_then(|m| m.strip_suffix(']'))
        .unwrap_or(message);
    let joined = BETWEEN.replace_all(inner, "; ").into_owned();
    if joined.is_empty() {
        "Route 53 refused the change".to_owned()
    } else {
        joined
    }
}

pub fn zone_of(z: &RawZone) -> Zone {
    Zone {
        id: plain_zone_id(&z.id),
        name: plain_name(Some(&z.name)),
        private: z.private,
        record_count: z.record_count,
        comment: z.comment.clone(),
    }
}

/// By name, then ID.
pub fn sort_zones(zones: &mut [Zone]) {
    zones.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));
}

fn truthy(s: &Option<String>) -> bool {
    s.as_deref().is_some_and(|s| !s.is_empty())
}

fn policy_of(r: &RawRecord) -> Policy {
    if r.weight.is_some() {
        Policy::Weighted
    } else if truthy(&r.failover) {
        Policy::Failover
    } else if truthy(&r.region) {
        Policy::Latency
    } else if r.geo.is_some() {
        Policy::Geolocation
    } else if r.geoproximity.is_some() {
        Policy::Geoproximity
    } else if r.multivalue {
        Policy::Multivalue
    } else if r.cidr {
        Policy::Ip
    } else {
        Policy::Simple
    }
}

fn location_of(r: &RawRecord) -> Option<String> {
    let g = r.geo.as_ref()?;
    let country = g.country.as_deref().filter(|c| !c.is_empty());
    let subdivision = g.subdivision.as_deref().filter(|s| !s.is_empty());
    match (country, subdivision) {
        (Some("*"), _) => Some("*".to_owned()),
        (Some(c), Some(s)) => Some(format!("{c}-{s}")),
        (Some(c), None) => Some(c.to_owned()),
        (None, _) => g
            .continent
            .as_deref()
            .filter(|c| !c.is_empty())
            .map(|c| format!("continent {c}")),
    }
}

/// A record as the console shows it; `targets` names what an alias points at.
pub fn record_of(r: &RawRecord, targets: &[AliasTarget]) -> Record {
    let alias = r.alias.as_ref().map(|a| Alias {
        dns_name: plain_name(Some(&a.dns_name)),
        zone_id: a.zone_id.clone(),
        evaluate_health: a.evaluate_health,
    });
    let target = alias.as_ref().and_then(|a| {
        targets
            .iter()
            .find(|t| t.dns_name == a.dns_name && (t.kind != "record" || t.zone_id == a.zone_id))
            .cloned()
    });
    Record {
        name: plain_name(Some(&r.name)),
        kind: r.kind.clone(),
        ttl: r.ttl,
        values: r.values.clone(),
        alias,
        target,
        set_id: r.set_id.clone(),
        policy: policy_of(r),
        weight: r.weight,
        region: r
            .region
            .clone()
            .or_else(|| r.geoproximity.clone().flatten()),
        failover: r.failover.clone(),
        location: location_of(r),
        health_check_id: r.health_check_id.clone(),
    }
}

/// This zone's own names, which an alias of the zone can point at.
pub fn record_targets(zone_id: &str, sets: &[RawRecord]) -> Vec<AliasTarget> {
    let mut names: Vec<String> = Vec::new();
    for r in sets
        .iter()
        .filter(|r| matches!(r.kind.as_str(), "A" | "AAAA" | "CNAME"))
    {
        let name = plain_name(Some(&r.name));
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names.sort();
    let href = format!("/route53/zone?id={}", encode_component(zone_id));
    names
        .into_iter()
        .map(|name| AliasTarget {
            kind: "record",
            label: name.clone(),
            dns_name: name,
            zone_id: zone_id.to_owned(),
            href: href.clone(),
        })
        .collect()
}

/// Distributions and load balancers an alias can name, by label.
pub fn service_targets(
    distributions: &[RawDistribution],
    balancers: &[RawBalancer],
) -> Vec<AliasTarget> {
    let mut all: Vec<AliasTarget> = distributions
        .iter()
        .map(|d| AliasTarget {
            kind: "distribution",
            label: format!("{} ({})", d.id, d.domain),
            dns_name: plain_name(Some(&d.domain)),
            zone_id: CLOUDFRONT_ZONE_ID.to_owned(),
            href: format!("/cloudfront/distribution?id={}", encode_component(&d.id)),
        })
        .chain(balancers.iter().map(|b| AliasTarget {
            kind: "load-balancer",
            label: b.name.clone(),
            dns_name: plain_name(Some(&b.dns_name)),
            zone_id: b.zone_id.clone(),
            href: format!("/ec2/load-balancers/view?arn={}", encode_component(&b.arn)),
        }))
        .collect();
    all.sort_by(|a, b| a.label.cmp(&b.label));
    all
}

pub fn in_zone(name: &str, zone: &str) -> bool {
    name == zone || name.ends_with(&format!(".{zone}"))
}

/// A geolocation record's location as Route 53 wants it: (continent, country, subdivision).
pub fn geo_of(location: Option<&str>) -> (Option<String>, Option<String>, Option<String>) {
    let loc = location.unwrap_or("*");
    if loc == "*" {
        (None, Some("*".to_owned()), None)
    } else if let Some(continent) = loc.strip_prefix("continent ") {
        (Some(continent.to_owned()), None, None)
    } else if loc.contains('-') {
        let mut parts = loc.split('-');
        let country = parts.next().unwrap_or_default().to_owned();
        let subdivision = parts.next().unwrap_or_default().to_owned();
        (None, Some(country), Some(subdivision))
    } else {
        (None, Some(loc.to_owned()), None)
    }
}

/// The same record (name, type and set identifier): an edit of it is one UPSERT.
pub fn identity(r: &RecordInput) -> String {
    format!(
        "{} {} {}",
        plain_name(Some(&r.name)),
        r.kind,
        r.set_id.as_deref().unwrap_or_default()
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{RawAlias, RawGeo};

    #[test]
    fn plain_names() {
        assert_eq!(plain_name(Some("\\052.Example.COM.")), "*.example.com");
        assert_eq!(plain_name(Some("a.b")), "a.b");
        assert_eq!(plain_name(None), "");
        assert_eq!(plain_zone_id("/hostedzone/Z1"), "Z1");
        assert_eq!(plain_zone_id("Z1"), "Z1");
    }

    #[test]
    fn change_messages() {
        assert_eq!(change_message("[a], [b]"), "a; b");
        assert_eq!(change_message(" plain "), "plain");
        assert_eq!(change_message(""), "Route 53 refused the change");
    }

    #[test]
    fn records_as_the_console_shows_them() {
        let raw = RawRecord {
            name: "g.p.example.".into(),
            kind: "A".into(),
            set_id: Some("de".into()),
            geo: Some(RawGeo {
                country: Some("US".into()),
                subdivision: Some("CA".into()),
                ..Default::default()
            }),
            ..Default::default()
        };
        let r = record_of(&raw, &[]);
        assert_eq!(
            (r.policy, r.location.as_deref()),
            (Policy::Geolocation, Some("US-CA"))
        );
        let alias = RawRecord {
            name: "al.p.example.".into(),
            kind: "A".into(),
            alias: Some(RawAlias {
                dns_name: "A.p.example.".into(),
                zone_id: "Z1".into(),
                evaluate_health: false,
            }),
            ..Default::default()
        };
        let targets = record_targets("Z1", std::slice::from_ref(&raw));
        assert_eq!(targets[0].href, "/route53/zone?id=Z1");
        let other = record_targets(
            "Z1",
            &[RawRecord {
                name: "a.p.example.".into(),
                kind: "A".into(),
                ..Default::default()
            }],
        );
        let r = record_of(&alias, &other);
        assert_eq!(r.target.map(|t| t.label), Some("a.p.example".to_owned()));
        assert_eq!(geo_of(Some("continent EU")).0.as_deref(), Some("EU"));
        assert_eq!(geo_of(None).1.as_deref(), Some("*"));
        assert!(in_zone("a.p.example", "p.example") && !in_zone("ap.example", "p.example"));
    }
}
