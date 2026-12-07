//! Health check statuses, as Route 53 decides them; the same as
//! `web/src/server/route53/health-checks.ts`.

use std::collections::{HashMap, HashSet};

use super::{HealthCheck, HealthStatus, RawHealthCheck, RawObservation, Tag};

/// AWS: a check is healthy while more than 18% of its checkers report success.
const HEALTHY_SHARE: f64 = 0.18;

pub fn is_success(o: &RawObservation) -> bool {
    o.status
        .as_deref()
        .unwrap_or_default()
        .starts_with("Success")
}

/// "HTTPS 127.0.0.1:443/index.html", "TCP example.com:25", "2 of 3 checks healthy", "alarm cpu".
pub fn target_of(h: &RawHealthCheck) -> String {
    let kind = h.kind.as_str();
    match kind {
        "CALCULATED" => format!(
            "{} of {} checks healthy",
            h.health_threshold.unwrap_or(0),
            h.children.len()
        ),
        "CLOUDWATCH_METRIC" => format!("alarm {}", h.alarm.as_deref().unwrap_or_default())
            .trim()
            .to_owned(),
        "RECOVERY_CONTROL" => "routing control".to_owned(),
        _ => {
            let host = h.domain.as_deref().or(h.ip.as_deref()).unwrap_or_default();
            let port = h
                .port
                .unwrap_or(if kind.starts_with("HTTPS") { 443 } else { 80 });
            let path = if kind == "TCP" {
                ""
            } else {
                h.path.as_deref().unwrap_or_default()
            };
            let shown = kind.strip_suffix("_STR_MATCH").unwrap_or(kind);
            format!("{shown} {host}:{port}{path}")
        }
    }
}

/// Each check's status, as Route 53 decides it: disabled is healthy, inverted flips, calculated
/// counts its children.
pub fn statuses_of(
    checks: &[RawHealthCheck],
    observations: &HashMap<String, Vec<RawObservation>>,
) -> HashMap<String, HealthStatus> {
    let by_id: HashMap<&str, &RawHealthCheck> = checks.iter().map(|h| (h.id.as_str(), h)).collect();
    let mut done = HashMap::new();
    fn visit(
        id: &str,
        depth: usize,
        by_id: &HashMap<&str, &RawHealthCheck>,
        observations: &HashMap<String, Vec<RawObservation>>,
        done: &mut HashMap<String, HealthStatus>,
    ) -> HealthStatus {
        if let Some(known) = done.get(id) {
            return *known;
        }
        let Some(h) = by_id.get(id).filter(|_| depth <= 4) else {
            return HealthStatus::Unknown;
        };
        let status = if h.disabled == Some(true) {
            HealthStatus::Healthy
        } else {
            let status = if h.kind == "CALCULATED" {
                let children: Vec<HealthStatus> = h
                    .children
                    .iter()
                    .map(|c| visit(c, depth + 1, by_id, observations, done))
                    .collect();
                let healthy = children
                    .iter()
                    .filter(|s| **s == HealthStatus::Healthy)
                    .count() as i64;
                if healthy >= i64::from(h.health_threshold.unwrap_or(0)) {
                    HealthStatus::Healthy
                } else if children.contains(&HealthStatus::Unknown) {
                    HealthStatus::Unknown
                } else {
                    HealthStatus::Unhealthy
                }
            } else {
                let seen = observations.get(id).map(Vec::as_slice).unwrap_or_default();
                if seen.is_empty() {
                    HealthStatus::Unknown
                } else if seen.iter().filter(|o| is_success(o)).count() as f64 / seen.len() as f64
                    > HEALTHY_SHARE
                {
                    HealthStatus::Healthy
                } else {
                    HealthStatus::Unhealthy
                }
            };
            match (h.inverted == Some(true), status) {
                (true, HealthStatus::Healthy) => HealthStatus::Unhealthy,
                (true, HealthStatus::Unhealthy) => HealthStatus::Healthy,
                (_, s) => s,
            }
        };
        done.insert(id.to_owned(), status);
        status
    }
    let mut seen = HashSet::new();
    for h in checks {
        if seen.insert(h.id.as_str()) {
            visit(&h.id, 0, &by_id, observations, &mut done);
        }
    }
    done
}

pub fn check_of(
    h: &RawHealthCheck,
    status: HealthStatus,
    seen: &[RawObservation],
    tags: &[Tag],
) -> HealthCheck {
    HealthCheck {
        id: h.id.clone(),
        name: tags
            .iter()
            .find(|t| t.key == "Name")
            .map(|t| t.value.clone())
            .unwrap_or_default(),
        kind: h.kind.clone(),
        target: target_of(h),
        status,
        report: seen.first().and_then(|o| o.status.clone()),
        checkers: seen.len(),
        healthy_checkers: seen.iter().filter(|o| is_success(o)).count(),
        inverted: h.inverted.unwrap_or(false),
        disabled: h.disabled.unwrap_or(false),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(id: &str, kind: &str) -> RawHealthCheck {
        RawHealthCheck {
            id: id.into(),
            kind: kind.into(),
            ..Default::default()
        }
    }

    fn seen(statuses: &[&str]) -> Vec<RawObservation> {
        statuses
            .iter()
            .map(|s| RawObservation {
                status: Some((*s).into()),
                ..Default::default()
            })
            .collect()
    }

    #[test]
    fn decides_statuses() {
        let mut inverted = check("inv", "HTTP");
        inverted.inverted = Some(true);
        let mut disabled = check("off", "HTTP");
        disabled.disabled = Some(true);
        let mut calc = check("calc", "CALCULATED");
        calc.children = vec!["up".into(), "down".into()];
        calc.health_threshold = Some(1);
        let mut calc2 = check("calc2", "CALCULATED");
        calc2.children = vec!["down".into(), "none".into()];
        calc2.health_threshold = Some(1);
        let checks = [
            check("up", "HTTPS"),
            check("down", "HTTPS"),
            check("none", "TCP"),
            inverted,
            disabled,
            calc,
            calc2,
        ];
        let observations = HashMap::from([
            ("up".to_owned(), seen(&["Success: 200", "Failure"])),
            ("down".to_owned(), seen(&["Failure", "Failure"])),
            ("inv".to_owned(), seen(&["Success"])),
            ("off".to_owned(), seen(&["Failure"])),
        ]);
        let s = statuses_of(&checks, &observations);
        let of = |id: &str| s.get(id).copied();
        assert_eq!(of("up"), Some(HealthStatus::Healthy));
        assert_eq!(of("down"), Some(HealthStatus::Unhealthy));
        assert_eq!(of("none"), Some(HealthStatus::Unknown));
        assert_eq!(of("inv"), Some(HealthStatus::Unhealthy));
        assert_eq!(of("off"), Some(HealthStatus::Healthy));
        assert_eq!(of("calc"), Some(HealthStatus::Healthy));
        assert_eq!(of("calc2"), Some(HealthStatus::Unknown));
    }

    #[test]
    fn names_targets() {
        let mut h = check("a", "HTTPS_STR_MATCH");
        h.ip = Some("127.0.0.1".into());
        h.path = Some("/x".into());
        assert_eq!(target_of(&h), "HTTPS 127.0.0.1:443/x");
        let mut t = check("b", "TCP");
        t.domain = Some("example.com".into());
        t.path = Some("/x".into());
        assert_eq!(target_of(&t), "TCP example.com:80");
        assert_eq!(target_of(&check("c", "CLOUDWATCH_METRIC")), "alarm");
        assert_eq!(
            target_of(&check("d", "CALCULATED")),
            "0 of 0 checks healthy"
        );
    }
}
