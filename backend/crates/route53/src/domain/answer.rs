//! What Route 53 on AWS would answer, from its documented rules; the same as
//! `web/src/server/route53/answer.ts`. The emulator applies simple and weighted records only
//! (measured), so this is worked out here: failover, latency, geolocation and multivalue follow
//! the health checks and the viewer's location.

use std::collections::HashMap;

use super::{
    AnswerRecord, AwsAnswer, HealthStatus, Policy, Record, Viewer,
    viewers::{continent_of_region, viewer_of},
};

const MAX_DEPTH: usize = 3;

fn norm(name: &str) -> String {
    let lower = name.to_lowercase();
    lower.strip_suffix('.').unwrap_or(&lower).to_owned()
}

fn pct(share: f64) -> String {
    format!("{}%", (share * 100.0).round() as i64)
}

fn label(r: &Record) -> &str {
    r.set_id.as_deref().unwrap_or(&r.name)
}

fn up(h: Option<bool>) -> bool {
    h != Some(false)
}

/// Some(true) healthy, Some(false) unhealthy, None no health check (Route 53 then treats the
/// record as healthy).
fn health_of(
    r: &Record,
    records: &[Record],
    health: &HashMap<String, HealthStatus>,
    depth: usize,
) -> Option<bool> {
    if let Some(id) = &r.health_check_id {
        return match health.get(id).copied().unwrap_or(HealthStatus::Unknown) {
            HealthStatus::Healthy => Some(true),
            HealthStatus::Unhealthy => Some(false),
            HealthStatus::Unknown => None,
        };
    }
    let alias = r.alias.as_ref()?;
    let to_record = r.target.as_ref().is_some_and(|t| t.kind == "record");
    if !(alias.evaluate_health && to_record && depth < MAX_DEPTH) {
        return None;
    }
    let target = norm(&alias.dns_name);
    let states: Vec<Option<bool>> = records
        .iter()
        .filter(|t| t.name == target && t.kind == r.kind)
        .map(|t| health_of(t, records, health, depth + 1))
        .collect();
    if states.is_empty() {
        return None;
    }
    if states.iter().any(|s| *s != Some(false)) {
        states.contains(&Some(true)).then_some(true)
    } else {
        Some(false)
    }
}

/// An alias inside the zone answers with its target's values; outside it, with the target's
/// addresses, named here.
fn values_of(
    r: &Record,
    records: &[Record],
    health: &HashMap<String, HealthStatus>,
    viewer: &Viewer,
    depth: usize,
) -> Vec<String> {
    let Some(alias) = &r.alias else {
        return r.values.clone();
    };
    if r.target.as_ref().is_some_and(|t| t.kind == "record") && depth < MAX_DEPTH {
        return answer_at(records, &alias.dns_name, &r.kind, health, viewer, depth + 1).values;
    }
    vec![norm(&alias.dns_name)]
}

/// Healthy ones, or all of them when none is: Route 53 then answers as if every record were
/// healthy. Indexes into the group, and whether all were down.
fn pool_of(states: &[Option<bool>]) -> (Vec<usize>, bool) {
    let healthy: Vec<usize> = (0..states.len()).filter(|i| up(states[*i])).collect();
    if healthy.is_empty() {
        ((0..states.len()).collect(), true)
    } else {
        (healthy, false)
    }
}

fn empty(code: &str, policy: &str, reason: String, records: Vec<AnswerRecord>) -> AwsAnswer {
    AwsAnswer {
        code: code.to_owned(),
        values: vec![],
        policy: policy.to_owned(),
        reason,
        records,
    }
}

const ALL_DOWN: &str = "Every record is unhealthy, so Route 53 answers as if all were healthy. ";

pub fn answer(
    records: &[Record],
    name: &str,
    kind: &str,
    health: &HashMap<String, HealthStatus>,
    viewer: &Viewer,
) -> AwsAnswer {
    answer_at(records, name, kind, health, viewer, 0)
}

fn answer_at(
    records: &[Record],
    name: &str,
    kind: &str,
    health: &HashMap<String, HealthStatus>,
    viewer: &Viewer,
    depth: usize,
) -> AwsAnswer {
    let name = norm(name);
    let mut at_name: Vec<&Record> = records.iter().filter(|r| r.name == name).collect();
    let mut wildcard = false;
    if at_name.is_empty() && name.contains('.') {
        let rest = name.split('.').skip(1).collect::<Vec<_>>().join(".");
        let star = format!("*.{rest}");
        at_name = records.iter().filter(|r| r.name == star).collect();
        wildcard = !at_name.is_empty();
    }
    if at_name.is_empty() {
        let reason = "No record has this name, so the name doesn't exist (NXDOMAIN).".to_owned();
        return empty("NXDOMAIN", "none", reason, vec![]);
    }
    let mut group: Vec<&Record> = at_name.iter().copied().filter(|r| r.kind == kind).collect();
    if group.is_empty() {
        let cname: Vec<&Record> = at_name
            .iter()
            .copied()
            .filter(|r| r.kind == "CNAME")
            .collect();
        if cname.is_empty() {
            let reason = format!("The name exists, but has no {kind} record: an empty answer.");
            return empty("NOERROR", "none", reason, vec![]);
        }
        group = cname;
    }
    let states: Vec<Option<bool>> = group
        .iter()
        .map(|r| health_of(r, records, health, depth))
        .collect();
    let mut rows: Vec<AnswerRecord> = group
        .iter()
        .zip(&states)
        .map(|(r, state)| AnswerRecord {
            set_id: r.set_id.clone(),
            values: values_of(r, records, health, viewer, depth),
            share: None,
            healthy: *state,
            health_check_id: r.health_check_id.clone(),
            chosen: false,
            note: None,
        })
        .collect();
    let first_name = group[0].name.clone();
    let pick = |rows: &mut Vec<AnswerRecord>, chosen: &[usize], policy: &str, reason: String| {
        for i in chosen {
            rows[*i].chosen = true;
        }
        for i in 0..rows.len() {
            if states[i] == Some(false) && !chosen.contains(&i) && rows[i].note.is_none() {
                rows[i].note = Some("Unhealthy: left out".to_owned());
            }
        }
        let mut values: Vec<String> = Vec::new();
        for i in chosen {
            for v in &rows[*i].values {
                if !values.contains(v) {
                    values.push(v.clone());
                }
            }
        }
        let lead = if wildcard {
            format!("The wildcard {first_name} matches. ")
        } else {
            String::new()
        };
        AwsAnswer {
            code: "NOERROR".to_owned(),
            values,
            policy: policy.to_owned(),
            reason: lead + &reason,
            records: rows.clone(),
        }
    };
    if group[0].kind == "CNAME" && kind != "CNAME" {
        let target = rows[0]
            .values
            .first()
            .cloned()
            .unwrap_or_else(|| "its target".to_owned());
        let reason = format!("A CNAME answers every type: the resolver then looks up {target}.");
        return pick(&mut rows, &[0], "cname", reason);
    }

    let place = viewer_of(viewer.country.as_deref());
    let country = viewer.country.as_deref().filter(|c| !c.is_empty());
    let region = viewer.region.as_deref().filter(|r| !r.is_empty());
    let where_ = country.map(|c| place.map(|p| p.name).unwrap_or(c).to_owned());
    match group[0].policy {
        Policy::Simple => {
            let r = group[0];
            let n = rows[0].values.len();
            let reason = match &r.alias {
                Some(a) if r.target.as_ref().is_some_and(|t| t.kind == "record") => {
                    let what = if n == 1 {
                        "value".to_owned()
                    } else {
                        format!("{n} values")
                    };
                    format!(
                        "An alias to {}: every query gets that record's {what}.",
                        norm(&a.dns_name)
                    )
                }
                Some(a) => format!(
                    "An alias to {}: AWS answers with that resource's IP addresses, which change as it scales.",
                    norm(&a.dns_name)
                ),
                None if n > 1 => {
                    format!("A simple record: every query gets all {n} values, in a random order.")
                }
                None => "A simple record: every query gets its value.".to_owned(),
            };
            pick(&mut rows, &[0], "simple", reason)
        }
        Policy::Weighted => {
            let (pool, all_down) = pool_of(&states);
            let weight = |i: usize| group[i].weight.unwrap_or(0) as f64;
            let total: f64 = pool.iter().map(|i| weight(*i)).sum();
            for (i, row) in rows.iter_mut().enumerate() {
                row.share = Some(if !pool.contains(&i) {
                    0.0
                } else if total == 0.0 {
                    1.0 / pool.len() as f64
                } else {
                    weight(i) / total
                });
            }
            let share = |i: usize| rows[i].share.unwrap_or(0.0);
            let mut best = pool[0];
            for i in &pool[1..] {
                if share(*i) > share(best) {
                    best = *i;
                }
            }
            let shares: Vec<String> = pool
                .iter()
                .map(|i| format!("{} {}", pct(share(*i)), label(group[*i])))
                .collect();
            let reason = format!(
                "{}Weighted: each query gets one record, in proportion to its weight ({}). Shown: the most likely.",
                if all_down { ALL_DOWN } else { "" },
                shares.join(", ")
            );
            pick(&mut rows, &[best], "weighted", reason)
        }
        Policy::Failover => {
            let primary = group
                .iter()
                .position(|r| r.failover.as_deref() == Some("PRIMARY"));
            let secondary = group
                .iter()
                .position(|r| r.failover.as_deref() == Some("SECONDARY"));
            let p = primary.and_then(|i| states[i]);
            if let Some(i) = primary.filter(|_| up(p)) {
                let reason = if p.is_none() {
                    "Failover: the primary has no health check, so Route 53 treats it as healthy and it always answers."
                } else {
                    "Failover: the primary's health check is healthy, so the primary answers."
                };
                return pick(&mut rows, &[i], "failover", reason.to_owned());
            }
            if let Some(i) = secondary.filter(|i| up(states[*i])) {
                let reason = if primary.is_some() {
                    "Failover: the primary's health check is failing, so the secondary answers."
                } else {
                    "Failover: there is no primary record, so the secondary answers."
                };
                return pick(&mut rows, &[i], "failover", reason.to_owned());
            }
            if let Some(i) = primary {
                let reason = if secondary.is_some() {
                    "Failover: both records are unhealthy, so Route 53 answers with the primary."
                } else {
                    "Failover: the primary is unhealthy and there is no secondary, so Route 53 still answers with the primary."
                };
                return pick(&mut rows, &[i], "failover", reason.to_owned());
            }
            let reason = "Failover: no record is marked primary.".to_owned();
            pick(&mut rows, &[0], "failover", reason)
        }
        Policy::Latency => {
            let (pool, all_down) = pool_of(&states);
            let lead = if all_down { ALL_DOWN } else { "" };
            let Some(region) = region else {
                let reason = format!(
                    "{lead}Latency: AWS answers with the record whose Region has the lowest latency for the viewer. Pick a viewer location to see it; shown: the first."
                );
                return pick(&mut rows, &[pool[0]], "latency", reason);
            };
            let region_of = |i: usize| group[i].region.as_deref();
            if let Some(i) = pool.iter().copied().find(|i| region_of(*i) == Some(region)) {
                let reason = format!(
                    "{lead}Latency: a viewer in {} is nearest {region}, and a record serves that Region.",
                    where_.as_deref().unwrap_or(region)
                );
                return pick(&mut rows, &[i], "latency", reason);
            }
            let continent = continent_of_region(region);
            let near = pool.iter().copied().find(|i| {
                region_of(*i)
                    .filter(|r| !r.is_empty())
                    .is_some_and(|r| continent_of_region(r) == continent)
            });
            if let Some(i) = near {
                let reason = format!(
                    "{lead}Latency: no record serves {region}. AWS measures which Region answers {} fastest; the console takes {}, on the same continent.",
                    where_.as_deref().unwrap_or("the viewer"),
                    region_of(i).unwrap_or_default()
                );
                return pick(&mut rows, &[i], "latency", reason);
            }
            let reason = format!(
                "{lead}Latency: no record serves a Region near {}. AWS answers with the fastest one it measures; shown: the first.",
                where_.as_deref().unwrap_or(region)
            );
            pick(&mut rows, &[pool[0]], "latency", reason)
        }
        Policy::Geolocation => {
            let continent = country.and(place).map(|p| p.continent);
            let mut levels: Vec<(String, String)> = Vec::new();
            if let Some(c) = country {
                let what = format!("the country {}", where_.as_deref().unwrap_or_default());
                levels.push((c.to_owned(), what));
            }
            if let Some(c) = continent {
                levels.push((format!("continent {c}"), format!("its continent ({c})")));
            }
            levels.push(("*".to_owned(), "the default record".to_owned()));
            let mut skipped: Vec<String> = Vec::new();
            for (location, what) in &levels {
                let Some(i) = group
                    .iter()
                    .position(|x| x.location.as_deref() == Some(location.as_str()))
                else {
                    continue;
                };
                if !up(states[i]) {
                    rows[i].note = Some("Unhealthy: Route 53 goes to the larger area".to_owned());
                    skipped.push(label(group[i]).to_owned());
                    continue;
                }
                let lead = if skipped.is_empty() {
                    String::new()
                } else {
                    let verb = if skipped.len() > 1 { "are" } else { "is" };
                    format!("{} {verb} unhealthy. ", skipped.join(", "))
                };
                let reason = match &where_ {
                    Some(w) if country.is_some() => format!(
                        "{lead}Geolocation: the most specific record for a viewer in {w} is {what}."
                    ),
                    _ => format!(
                        "{lead}Geolocation: pick a viewer location. A viewer whose location Route 53 can't tell gets the default record."
                    ),
                };
                return pick(&mut rows, &[i], "geolocation", reason);
            }
            for (i, row) in rows.iter_mut().enumerate() {
                if states[i] == Some(false) && row.note.is_none() {
                    row.note = Some("Unhealthy: left out".to_owned());
                }
            }
            let reason = format!(
                "Geolocation: no record covers {} and there is no healthy default record, so Route 53 answers with no record.",
                where_.as_deref().unwrap_or("a viewer of unknown location")
            );
            empty("NOERROR", "geolocation", reason, rows)
        }
        Policy::Geoproximity => {
            let (pool, _) = pool_of(&states);
            let near = region
                .and_then(|r| {
                    pool.iter()
                        .copied()
                        .find(|i| group[*i].region.as_deref() == Some(r))
                })
                .unwrap_or(pool[0]);
            let reason = "Geoproximity: AWS answers with the nearest location, moved by each record's bias. The console doesn't map distances: it takes the record in the viewer's Region, else the first.".to_owned();
            pick(&mut rows, &[near], "geoproximity", reason)
        }
        Policy::Multivalue => {
            let (pool, all_down) = pool_of(&states);
            let chosen: Vec<usize> = pool.iter().copied().take(8).collect();
            let reason = if all_down {
                "Multivalue: every record is unhealthy, so Route 53 answers with up to 8 of them anyway.".to_owned()
            } else {
                format!(
                    "Multivalue: up to 8 healthy records, each with its values ({} here){}.",
                    chosen.len(),
                    if pool.len() < group.len() {
                        "; unhealthy ones are left out"
                    } else {
                        ""
                    }
                )
            };
            pick(&mut rows, &chosen, "multivalue", reason)
        }
        Policy::Ip => {
            let reason = "IP-based: Route 53 matches the viewer's IP address to a CIDR collection, which the console doesn't evaluate. Shown: the first record.".to_owned();
            pick(&mut rows, &[0], "ip", reason)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Alias, AliasTarget};

    fn rec(name: &str, kind: &str, values: &[&str]) -> Record {
        Record {
            name: name.into(),
            kind: kind.into(),
            ttl: Some(60),
            values: values.iter().map(|v| (*v).to_owned()).collect(),
            alias: None,
            target: None,
            set_id: None,
            policy: Policy::Simple,
            weight: None,
            region: None,
            failover: None,
            location: None,
            health_check_id: None,
        }
    }

    fn with(mut r: Record, set: &str, policy: Policy) -> Record {
        r.set_id = Some(set.into());
        r.policy = policy;
        r
    }

    fn health(pairs: &[(&str, HealthStatus)]) -> HashMap<String, HealthStatus> {
        pairs.iter().map(|(k, v)| ((*k).to_owned(), *v)).collect()
    }

    fn viewer(country: Option<&str>, region: Option<&str>) -> Viewer {
        Viewer {
            country: country.map(str::to_owned),
            region: region.map(str::to_owned),
        }
    }

    fn ask(
        records: &[Record],
        name: &str,
        kind: &str,
        h: &HashMap<String, HealthStatus>,
        v: &Viewer,
    ) -> AwsAnswer {
        answer(records, name, kind, h, v)
    }

    #[test]
    fn simple_and_missing_names() {
        let records = [
            rec("a.p.example", "A", &["10.0.0.1", "10.0.0.2"]),
            rec("t.p.example", "TXT", &["\"x\""]),
        ];
        let none = HashMap::new();
        let v = Viewer::default();
        let a = ask(&records, "A.p.example.", "A", &none, &v);
        assert_eq!((a.code.as_str(), a.policy.as_str()), ("NOERROR", "simple"));
        assert_eq!(a.values, ["10.0.0.1", "10.0.0.2"]);
        assert_eq!(
            a.reason,
            "A simple record: every query gets all 2 values, in a random order."
        );
        assert!(a.records[0].chosen);
        let nx = ask(&records, "nope.p.example", "A", &none, &v);
        assert_eq!((nx.code.as_str(), nx.policy.as_str()), ("NXDOMAIN", "none"));
        assert_eq!(
            nx.reason,
            "No record has this name, so the name doesn't exist (NXDOMAIN)."
        );
        let empty = ask(&records, "t.p.example", "A", &none, &v);
        assert_eq!((empty.code.as_str(), empty.values.len()), ("NOERROR", 0));
        assert_eq!(
            empty.reason,
            "The name exists, but has no A record: an empty answer."
        );
    }

    #[test]
    fn weighted_shares() {
        let mut big = with(
            rec("w.p.example", "A", &["10.0.1.90"]),
            "w0",
            Policy::Weighted,
        );
        big.weight = Some(90);
        let mut small = with(
            rec("w.p.example", "A", &["10.0.1.10"]),
            "w1",
            Policy::Weighted,
        );
        small.weight = Some(10);
        let a = ask(
            &[small.clone(), big.clone()],
            "w.p.example",
            "A",
            &HashMap::new(),
            &Viewer::default(),
        );
        assert_eq!(a.values, ["10.0.1.90"]);
        assert_eq!(
            a.records.iter().map(|r| r.share).collect::<Vec<_>>(),
            [Some(0.1), Some(0.9)]
        );
        assert_eq!(
            a.reason,
            "Weighted: each query gets one record, in proportion to its weight (10% w1, 90% w0). Shown: the most likely."
        );
        let mut zero_a = with(rec("z.p.example", "A", &["1.1.1.1"]), "a", Policy::Weighted);
        zero_a.weight = Some(0);
        let mut zero_b = with(rec("z.p.example", "A", &["2.2.2.2"]), "b", Policy::Weighted);
        zero_b.weight = Some(0);
        let z = ask(
            &[zero_a, zero_b],
            "z.p.example",
            "A",
            &HashMap::new(),
            &Viewer::default(),
        );
        assert_eq!(
            z.records.iter().map(|r| r.share).collect::<Vec<_>>(),
            [Some(0.5), Some(0.5)]
        );
        assert_eq!(z.values, ["1.1.1.1"]);
        // Every record unhealthy: answered as if all were healthy.
        big.health_check_id = Some("h".into());
        small.health_check_id = Some("h".into());
        let down = health(&[("h", HealthStatus::Unhealthy)]);
        let d = ask(&[big, small], "w.p.example", "A", &down, &Viewer::default());
        assert!(d.reason.starts_with(ALL_DOWN));
        assert_eq!(d.values, ["10.0.1.90"]);
    }

    #[test]
    fn failover_follows_the_primary() {
        let mut primary = with(
            rec("f.p.example", "A", &["10.0.3.1"]),
            "primary",
            Policy::Failover,
        );
        primary.failover = Some("PRIMARY".into());
        primary.health_check_id = Some("hc".into());
        let mut secondary = with(
            rec("f.p.example", "A", &["10.0.3.2"]),
            "secondary",
            Policy::Failover,
        );
        secondary.failover = Some("SECONDARY".into());
        let records = [primary.clone(), secondary.clone()];
        let v = Viewer::default();
        let down = ask(
            &records,
            "f.p.example",
            "A",
            &health(&[("hc", HealthStatus::Unhealthy)]),
            &v,
        );
        assert_eq!(down.values, ["10.0.3.2"]);
        assert_eq!(
            down.reason,
            "Failover: the primary's health check is failing, so the secondary answers."
        );
        assert_eq!(down.records[0].note.as_deref(), Some("Unhealthy: left out"));
        assert_eq!(down.records[0].healthy, Some(false));
        let ok = ask(
            &records,
            "f.p.example",
            "A",
            &health(&[("hc", HealthStatus::Healthy)]),
            &v,
        );
        assert_eq!(ok.values, ["10.0.3.1"]);
        assert_eq!(
            ok.reason,
            "Failover: the primary's health check is healthy, so the primary answers."
        );
        let unknown = ask(&records, "f.p.example", "A", &HashMap::new(), &v);
        assert_eq!(
            unknown.reason,
            "Failover: the primary has no health check, so Route 53 treats it as healthy and it always answers."
        );
        let mut both = secondary;
        both.health_check_id = Some("hc".into());
        let all = ask(
            &[primary, both],
            "f.p.example",
            "A",
            &health(&[("hc", HealthStatus::Unhealthy)]),
            &v,
        );
        assert_eq!(all.values, ["10.0.3.1"]);
        assert_eq!(
            all.reason,
            "Failover: both records are unhealthy, so Route 53 answers with the primary."
        );
    }

    #[test]
    fn latency_by_region() {
        let mut eu = with(
            rec("l.p.example", "A", &["10.0.5.2"]),
            "euw1",
            Policy::Latency,
        );
        eu.region = Some("eu-west-1".into());
        let mut us = with(
            rec("l.p.example", "A", &["10.0.5.1"]),
            "use1",
            Policy::Latency,
        );
        us.region = Some("us-east-1".into());
        let records = [eu, us];
        let none = HashMap::new();
        let exact = ask(
            &records,
            "l.p.example",
            "A",
            &none,
            &viewer(Some("US"), Some("us-east-1")),
        );
        assert_eq!(exact.values, ["10.0.5.1"]);
        assert_eq!(
            exact.reason,
            "Latency: a viewer in United States is nearest us-east-1, and a record serves that Region."
        );
        let near = ask(
            &records,
            "l.p.example",
            "A",
            &none,
            &viewer(Some("DE"), Some("eu-central-1")),
        );
        assert_eq!(near.values, ["10.0.5.2"]);
        assert_eq!(
            near.reason,
            "Latency: no record serves eu-central-1. AWS measures which Region answers Germany fastest; the console takes eu-west-1, on the same continent."
        );
        let far = ask(
            &records,
            "l.p.example",
            "A",
            &none,
            &viewer(Some("JP"), Some("ap-northeast-1")),
        );
        assert_eq!(far.values, ["10.0.5.2"]);
        assert_eq!(
            far.reason,
            "Latency: no record serves a Region near Japan. AWS answers with the fastest one it measures; shown: the first."
        );
        let unpicked = ask(&records, "l.p.example", "A", &none, &Viewer::default());
        assert!(
            unpicked
                .reason
                .ends_with("Pick a viewer location to see it; shown: the first.")
        );
    }

    #[test]
    fn geolocation_from_country_to_default() {
        let mut de = with(
            rec("g.p.example", "A", &["10.0.6.49"]),
            "de",
            Policy::Geolocation,
        );
        de.location = Some("DE".into());
        let mut eu = with(
            rec("g.p.example", "A", &["10.0.6.2"]),
            "eu",
            Policy::Geolocation,
        );
        eu.location = Some("continent EU".into());
        let mut default = with(
            rec("g.p.example", "A", &["10.0.6.1"]),
            "default",
            Policy::Geolocation,
        );
        default.location = Some("*".into());
        let none = HashMap::new();
        let records = [de.clone(), eu.clone(), default.clone()];
        let country = ask(
            &records,
            "g.p.example",
            "A",
            &none,
            &viewer(Some("DE"), None),
        );
        assert_eq!(country.values, ["10.0.6.49"]);
        assert_eq!(
            country.reason,
            "Geolocation: the most specific record for a viewer in Germany is the country Germany."
        );
        let continent = ask(
            &records,
            "g.p.example",
            "A",
            &none,
            &viewer(Some("FR"), None),
        );
        assert_eq!(continent.values, ["10.0.6.2"]);
        assert_eq!(
            continent.reason,
            "Geolocation: the most specific record for a viewer in France is its continent (EU)."
        );
        let fallback = ask(
            &records,
            "g.p.example",
            "A",
            &none,
            &viewer(Some("JP"), None),
        );
        assert_eq!(fallback.values, ["10.0.6.1"]);
        let unknown = ask(&records, "g.p.example", "A", &none, &Viewer::default());
        assert_eq!(
            unknown.reason,
            "Geolocation: pick a viewer location. A viewer whose location Route 53 can't tell gets the default record."
        );
        // The country's record is unhealthy: Route 53 goes to the continent.
        let mut sick = de;
        sick.health_check_id = Some("hc".into());
        let skipped = ask(
            &[sick, eu.clone()],
            "g.p.example",
            "A",
            &health(&[("hc", HealthStatus::Unhealthy)]),
            &viewer(Some("DE"), None),
        );
        assert_eq!(skipped.values, ["10.0.6.2"]);
        assert_eq!(
            skipped.reason,
            "de is unhealthy. Geolocation: the most specific record for a viewer in Germany is its continent (EU)."
        );
        assert_eq!(
            skipped.records[0].note.as_deref(),
            Some("Unhealthy: Route 53 goes to the larger area")
        );
        // No record for the viewer and no default: an empty NOERROR.
        let nothing = ask(&[eu], "g.p.example", "A", &none, &viewer(Some("JP"), None));
        assert_eq!(
            (
                nothing.code.as_str(),
                nothing.values.len(),
                nothing.policy.as_str()
            ),
            ("NOERROR", 0, "geolocation")
        );
        assert_eq!(
            nothing.reason,
            "Geolocation: no record covers Japan and there is no healthy default record, so Route 53 answers with no record."
        );
    }

    #[test]
    fn multivalue_leaves_out_unhealthy_records() {
        let mut records: Vec<Record> = (1..=10)
            .map(|i| {
                with(
                    rec("m.p.example", "A", &[&format!("10.0.7.{i}")]),
                    &format!("m{i}"),
                    Policy::Multivalue,
                )
            })
            .collect();
        records[2].health_check_id = Some("hc".into());
        let a = ask(
            &records,
            "m.p.example",
            "A",
            &health(&[("hc", HealthStatus::Unhealthy)]),
            &Viewer::default(),
        );
        assert_eq!(a.values.len(), 8);
        assert!(!a.values.contains(&"10.0.7.3".to_owned()));
        assert_eq!(
            a.reason,
            "Multivalue: up to 8 healthy records, each with its values (8 here); unhealthy ones are left out."
        );
        assert_eq!(a.records[2].note.as_deref(), Some("Unhealthy: left out"));
    }

    #[test]
    fn wildcards_and_cnames() {
        let records = [
            rec("*.p.example", "A", &["10.9.9.9"]),
            rec("c.p.example", "CNAME", &["a.p.example"]),
            rec("a.p.example", "A", &["10.0.0.1"]),
        ];
        let none = HashMap::new();
        let v = Viewer::default();
        let w = ask(&records, "anything.p.example", "A", &none, &v);
        assert_eq!(w.values, ["10.9.9.9"]);
        assert_eq!(
            w.reason,
            "The wildcard *.p.example matches. A simple record: every query gets its value."
        );
        let c = ask(&records, "c.p.example", "TXT", &none, &v);
        assert_eq!(
            (c.policy.as_str(), c.values.clone()),
            ("cname", vec!["a.p.example".to_owned()])
        );
        assert_eq!(
            c.reason,
            "A CNAME answers every type: the resolver then looks up a.p.example."
        );
        let direct = ask(&records, "c.p.example", "CNAME", &none, &v);
        assert_eq!(direct.policy, "simple");
    }

    #[test]
    fn aliases_answer_with_their_target() {
        let target = AliasTarget {
            kind: "record",
            label: "a.p.example".into(),
            dns_name: "a.p.example".into(),
            zone_id: "Z1".into(),
            href: String::new(),
        };
        let mut alias = rec("al.p.example", "A", &[]);
        alias.ttl = None;
        alias.alias = Some(Alias {
            dns_name: "a.p.example".into(),
            zone_id: "Z1".into(),
            evaluate_health: false,
        });
        alias.target = Some(target);
        let mut cdn = rec("cdn.p.example", "A", &[]);
        cdn.alias = Some(Alias {
            dns_name: "127.0.0.1:39811".into(),
            zone_id: "Z2FDTNDATAQYW2".into(),
            evaluate_health: false,
        });
        let records = [
            rec("a.p.example", "A", &["10.0.0.1", "10.0.0.2"]),
            alias,
            cdn,
        ];
        let none = HashMap::new();
        let a = ask(&records, "al.p.example", "A", &none, &Viewer::default());
        assert_eq!(a.values, ["10.0.0.1", "10.0.0.2"]);
        assert_eq!(
            a.reason,
            "An alias to a.p.example: every query gets that record's 2 values."
        );
        let d = ask(&records, "cdn.p.example", "A", &none, &Viewer::default());
        assert_eq!(d.values, ["127.0.0.1:39811"]);
        assert_eq!(
            d.reason,
            "An alias to 127.0.0.1:39811: AWS answers with that resource's IP addresses, which change as it scales."
        );
    }
}
