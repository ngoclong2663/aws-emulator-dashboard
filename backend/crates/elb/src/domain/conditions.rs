//! What a rule must look like, the same checks as `web/src/features/elb/schemas/rule-schemas.ts`.
//! The emulator takes almost anything (measured); these are AWS's own rules.

use std::net::{Ipv4Addr, Ipv6Addr};

use super::{NewAction, NewCondition, checks, checks::Problem};

type Check = Result<(), &'static str>;

/// AWS quotas, enforced by the emulator too.
const MAX_VALUES: usize = 5;
const MAX_WILDCARDS: usize = 6;
pub const MAX_PRIORITY: u32 = 50_000;

fn ensure(ok: bool, message: &'static str) -> Check {
    if ok { Ok(()) } else { Err(message) }
}

fn only(text: &str, extra: &str) -> bool {
    !text.is_empty()
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

/// "key=value", or a value for any key.
pub fn split_query(text: &str) -> (Option<&str>, &str) {
    match text.split_once('=') {
        Some((key, value)) => (Some(key), value),
        None => (None, text),
    }
}

fn path(v: &str) -> Check {
    ensure(v.chars().count() <= 128, "Path: at most 128 characters")?;
    ensure(
        only(v, "_-.$/~\"'@:+&*?"),
        "Path: letters, digits and _ - . $ / ~ \" ' @ : + & * ? only",
    )?;
    ensure(
        v.starts_with(['/', '*', '?']),
        "A path starts with / (or a wildcard), or it never matches",
    )
}

fn host(v: &str) -> Check {
    ensure(v.chars().count() <= 128, "Host: at most 128 characters")?;
    ensure(
        only(v, "-.*?"),
        "Host: letters, digits and - . * ? only, without a port",
    )?;
    let letters_last = v
        .rsplit_once('.')
        .is_some_and(|(_, last)| !last.is_empty() && last.bytes().all(|b| b.is_ascii_alphabetic()));
    ensure(
        letters_last,
        "A host has a dot, and only letters after the last one",
    )
}

fn query(v: &str) -> Check {
    let (key, value) = split_query(v);
    ensure(
        key != Some("") && !value.is_empty(),
        "Query: key=value, or a value alone",
    )?;
    let long = |t: &str| t.chars().count() > 128;
    ensure(
        !long(key.unwrap_or("")) && !long(value),
        "Query: at most 128 characters",
    )?;
    ensure(
        v.bytes().all(|b| (0x21..=0x7e).contains(&b)),
        "Query: no spaces or special characters, encode them with %",
    )
}

fn is_range(text: &str) -> bool {
    let Some((ip, bits)) = text.split_once('/') else {
        return false;
    };
    let within = |max: u8| {
        bits.bytes().all(|b| b.is_ascii_digit())
            && (bits == "0" || !bits.starts_with('0'))
            && bits.parse::<u8>().is_ok_and(|n| n <= max)
    };
    (ip.parse::<Ipv4Addr>().is_ok() && within(32))
        || (ip.parse::<Ipv6Addr>().is_ok() && within(128))
}

fn value(field: &str, v: &str) -> Check {
    let printable =
        |v: &str| (1..=128).contains(&v.len()) && v.bytes().all(|b| (0x20..=0x7e).contains(&b));
    let method = |v: &str| {
        (1..=40).contains(&v.len())
            && v.bytes()
                .all(|b| b.is_ascii_uppercase() || b == b'-' || b == b'_')
    };
    match field {
        "path-pattern" => path(v),
        "host-header" => host(v),
        "http-header" => ensure(printable(v), "Header value: 1–128 plain characters"),
        "http-request-method" => ensure(method(v), "Method: capital letters, - and _ only"),
        "query-string" => query(v),
        "source-ip" => ensure(
            v != "255.255.255.255/32" && is_range(v),
            "Source IP: a range, such as 10.0.0.0/8",
        ),
        _ => Err("Choose a condition"),
    }
}

fn condition(c: &NewCondition) -> Check {
    let fields = [
        "path-pattern",
        "host-header",
        "http-header",
        "http-request-method",
        "query-string",
        "source-ip",
    ];
    ensure(fields.contains(&c.field.as_str()), "Choose a condition")?;
    if c.field == "http-header" {
        let name = &c.header;
        ensure(
            name.len() <= 40 && only(name, "!#$%&'+-.^_`|~"),
            "Header name: 1–40 letters, digits and hyphens",
        )?;
        ensure(
            !name.eq_ignore_ascii_case("host"),
            "Use a host condition for the Host header",
        )?;
    }
    let filled = !c.values.is_empty() && c.values.iter().all(|v| !v.is_empty());
    ensure(filled, "Enter a value")?;
    c.values.iter().try_for_each(|v| value(&c.field, v))
}

pub fn conditions(all: &[NewCondition]) -> Check {
    ensure(!all.is_empty(), "Add a condition")?;
    all.iter().try_for_each(condition)?;
    let count = |field: &str| all.iter().filter(|c| c.field == field).count();
    let once = [
        "path-pattern",
        "host-header",
        "http-request-method",
        "source-ip",
    ];
    ensure(
        once.iter().all(|f| count(f) <= 1),
        "Path, host, method and source IP can each be used once: put all values in one condition",
    )?;
    let values: usize = all.iter().map(|c| c.values.len()).sum();
    ensure(values <= MAX_VALUES, "At most 5 values in a rule")?;
    let with = ["path-pattern", "host-header", "http-header", "query-string"];
    let wildcards = all
        .iter()
        .filter(|c| with.contains(&c.field.as_str()))
        .flat_map(|c| &c.values)
        .flat_map(|v| v.chars())
        .filter(|c| matches!(c, '*' | '?'))
        .count();
    ensure(
        wildcards <= MAX_WILDCARDS,
        "At most 6 wildcards (* and ?) in a rule",
    )
}

/// Every wrong field, with its first problem.
pub fn rule(conditions_: &[NewCondition], action: &NewAction) -> Result<(), Vec<Problem>> {
    let mut problems = Vec::new();
    if let Err(message) = conditions(conditions_) {
        problems.push(("conditions", message.to_owned()));
    }
    problems.extend(checks::action(action).err());
    if problems.is_empty() {
        Ok(())
    } else {
        Err(problems)
    }
}

/// After the last one, or in the first gap when the last one has the highest priority there is.
pub fn next_priority(used: &[u32]) -> u32 {
    let last = used.iter().copied().max().unwrap_or(0);
    if last < MAX_PRIORITY {
        return last + 1;
    }
    (1..=MAX_PRIORITY)
        .find(|p| !used.contains(p))
        .unwrap_or(MAX_PRIORITY)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(field: &str, values: &[&str]) -> NewCondition {
        NewCondition {
            field: field.into(),
            header: if field == "http-header" { "X-A" } else { "" }.into(),
            values: values.iter().map(|v| (*v).to_owned()).collect(),
        }
    }

    fn ok(field: &str, v: &str) -> bool {
        conditions(&[one(field, &[v])]).is_ok()
    }

    #[test]
    fn checks_values() {
        let long = format!("/{}", "a".repeat(127));
        let longer = format!("{long}a");
        for (field, good, bad) in [
            (
                "path-pattern",
                vec!["/", "/api/*", "*.jpg", "?a", "/a~b@c:d+e&f'g\"", &long],
                vec!["", "x", "/a b", "/é", "/a#b", "/a%20", &longer],
            ),
            (
                "host-header",
                vec!["a.test", "*.my-app.test", "A.TEST", "?.b.test"],
                vec![
                    "localhost",
                    "a.test:80",
                    "a_b.test",
                    "a.t3st",
                    "a.",
                    "a.*",
                    "",
                ],
            ),
            (
                "http-header",
                vec!["x", "*Chrome*", "a b"],
                vec!["", "é", "a\tb"],
            ),
            (
                "http-request-method",
                vec!["GET", "PURGE", "A-B_C"],
                vec!["get", "G*", "", "G1"],
            ),
            (
                "query-string",
                vec!["a=1", "any", "a=b=c", "a=*"],
                vec!["", "=1", "a=", "a b", "é"],
            ),
            (
                "source-ip",
                vec![
                    "10.0.0.0/8",
                    "0.0.0.0/0",
                    "10.0.0.1/32",
                    "2001:db8::/32",
                    "::/0",
                ],
                vec![
                    "10.0.0.1",
                    "x",
                    "10.0.0.0/33",
                    "300.0.0.0/8",
                    "10.0.0.0/08",
                    "2001:db8::/129",
                    "255.255.255.255/32",
                    "10.0.0.0/",
                ],
            ),
        ] {
            for v in good {
                assert!(ok(field, v), "{field} should take {v:?}");
            }
            for v in bad {
                assert!(!ok(field, v), "{field} should refuse {v:?}");
            }
        }
        assert!(!ok("color", "red"));
    }

    #[test]
    fn checks_header_names() {
        let with = |header: &str| {
            let c = NewCondition {
                header: header.into(),
                ..one("http-header", &["x"])
            };
            conditions(&[c]).is_ok()
        };
        for good in ["X-A", "user-agent", "a_b"] {
            assert!(with(good), "{good}");
        }
        for bad in ["", "a b", "X-*", "Host", "host", &"a".repeat(41)] {
            assert!(!with(bad), "{bad}");
        }
    }

    #[test]
    fn checks_conditions_together() {
        let path = one("path-pattern", &["/a"]);
        let header = one("http-header", &["x"]);
        let query = one("query-string", &["a=1"]);
        assert!(conditions(&[path.clone(), header.clone(), header.clone()]).is_ok());
        assert!(conditions(&[query.clone(), query.clone()]).is_ok());
        assert!(conditions(&[path.clone(), path.clone()]).is_err());
        assert!(conditions(&[]).is_err());
        assert!(conditions(&[one("path-pattern", &[])]).is_err());
        let five = one("path-pattern", &["/1", "/2", "/3", "/4", "/5"]);
        assert!(conditions(std::slice::from_ref(&five)).is_ok());
        assert!(conditions(&[five, header]).is_err());
        assert!(ok("path-pattern", "/*a*b*c*d*e*"));
        assert!(!ok("path-pattern", "/*a*b*c*d*e*f*"));
    }

    #[test]
    fn finds_the_next_priority() {
        assert_eq!(next_priority(&[]), 1);
        assert_eq!(next_priority(&[5, 10]), 11);
        assert_eq!(next_priority(&[1, 2, 50_000]), 3);
    }
}
