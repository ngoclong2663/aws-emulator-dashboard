//! Pure rules: what the emulator runs, what a zip holds, and who may call a function.

use std::collections::BTreeMap;

use percent_encoding::percent_decode_str;
use serde_json::Value;

use super::Permission;

/// The runtimes the emulator runs (measured). Others are created, then refused at the first call.
pub const RUNTIMES: &[&str] = &["nodejs22.x", "nodejs20.x", "python3.13", "python3.12"];

/// A zip sent in the call travels base64-encoded, inside the emulator's 16 MiB request limit
/// (measured: 11 MB works, 13 MB gets 413).
pub const MAX_ZIP_BYTES: usize = 12_000_000;

/// A bucket holds at most 64 MiB, so no zip in S3 is bigger.
pub const MAX_S3_ZIP_BYTES: i64 = 64 * 1024 * 1024;

/// The end of a zip in S3 that is read to find its file names.
pub const ZIP_TAIL_BYTES: i64 = 1024 * 1024;

pub const MAX_EVENT_BYTES: usize = 1024 * 1024;

/// AWS's limit for all environment variables together.
pub const MAX_ENVIRONMENT_BYTES: usize = 4096;

pub fn runnable(runtime: Option<&str>) -> bool {
    runtime.is_some_and(|r| RUNTIMES.contains(&r))
}

/// 1 to 64 letters, digits, hyphens and underscores.
pub fn is_function_name(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A letter, then at least one letter, digit or underscore, as AWS requires (the emulator accepts
/// other names).
pub fn is_environment_name(name: &str) -> bool {
    let mut chars = name.chars();
    chars.next().is_some_and(|c| c.is_ascii_alphabetic())
        && name.len() >= 2
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

pub fn environment_bytes(variables: &BTreeMap<String, String>) -> usize {
    variables.iter().map(|(k, v)| k.len() + v.len()).sum()
}

#[derive(Debug, PartialEq, Eq)]
pub struct NotZip;

fn u16_at(bytes: &[u8], at: usize) -> Option<usize> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?) as usize)
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u64> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as u64)
}

/// The file names in a zip, from its central directory. `bytes` may be only the end of the file,
/// starting at `start`. `Ok(None)`: a zip whose names aren't in `bytes` (or a ZIP64 one).
pub fn zip_names(bytes: &[u8], start: u64) -> Result<Option<Vec<String>>, NotZip> {
    const END: [u8; 4] = [0x50, 0x4b, 0x05, 0x06];
    const ENTRY: [u8; 4] = [0x50, 0x4b, 0x01, 0x02];
    if bytes.len() < 22 {
        return Err(NotZip);
    }
    let lowest = bytes.len().saturating_sub(22 + 65_535);
    let end = (lowest..=bytes.len() - 22)
        .rev()
        .find(|&i| bytes[i..i + 4] == END)
        .ok_or(NotZip)?;
    let count = u16_at(bytes, end + 10).ok_or(NotZip)?;
    let offset = u32_at(bytes, end + 16).ok_or(NotZip)?;
    if count == 0xFFFF || offset == 0xFFFF_FFFF {
        return Ok(None);
    }
    let Some(mut at) = offset.checked_sub(start).map(|o| o as usize) else {
        return Ok(None);
    };
    let mut names = Vec::with_capacity(count);
    for _ in 0..count {
        if bytes.get(at..at + 4) != Some(&ENTRY[..]) {
            return Err(NotZip);
        }
        let name_len = u16_at(bytes, at + 28).ok_or(NotZip)?;
        let extra = u16_at(bytes, at + 30).ok_or(NotZip)?;
        let comment = u16_at(bytes, at + 32).ok_or(NotZip)?;
        let name = bytes.get(at + 46..at + 46 + name_len).ok_or(NotZip)?;
        names.push(String::from_utf8_lossy(name).into_owned());
        at += 46 + name_len + extra + comment;
    }
    Ok(Some(names))
}

/// The files that may hold the handler's code. None: the handler isn't `file.function`.
pub fn handler_files(runtime: &str, handler: &str) -> Option<Vec<String>> {
    let (module, function) = handler.rsplit_once('.')?;
    if module.is_empty() || function.is_empty() {
        return None;
    }
    if runtime.starts_with("python") {
        let path = module.replace('.', "/");
        Some(vec![format!("{path}.py"), format!("{path}/__init__.py")])
    } else {
        Some(
            ["js", "mjs", "cjs"]
                .iter()
                .map(|ext| format!("{module}.{ext}"))
                .collect(),
        )
    }
}

/// IAM returns trust policies URL-encoded. True when Lambda may assume the role.
pub fn trusts_lambda(raw: &str) -> bool {
    let decoded = percent_decode_str(raw).decode_utf8_lossy();
    let Ok(doc) = serde_json::from_str::<Value>(&decoded) else {
        return false;
    };
    let texts = |v: Option<&Value>| -> Vec<String> {
        match v {
            Some(Value::String(s)) => vec![s.clone()],
            Some(Value::Array(all)) => all
                .iter()
                .filter_map(|x| x.as_str().map(str::to_owned))
                .collect(),
            _ => vec![],
        }
    };
    let statements = match doc.get("Statement") {
        Some(Value::Array(all)) => all.clone(),
        Some(one) => vec![one.clone()],
        None => return false,
    };
    statements.iter().any(|s| {
        let allows = s.get("Effect").and_then(Value::as_str) == Some("Allow");
        let assumes = texts(s.get("Action"))
            .iter()
            .any(|a| ["sts:assumerole", "sts:*", "*"].contains(&a.to_lowercase().as_str()));
        let services = texts(s.get("Principal").and_then(|p| p.get("Service")));
        allows && assumes && services.iter().any(|x| x == "lambda.amazonaws.com")
    })
}

/// The ARN of a rule: the default bus leaves its name out.
pub fn rule_arn(function_arn: &str, bus: &str, rule: &str) -> String {
    let parts: Vec<&str> = function_arn.split(':').collect();
    let (region, account) = (
        parts.get(3).copied().unwrap_or_default(),
        parts.get(4).copied().unwrap_or_default(),
    );
    let path = if bus == "default" {
        rule.to_owned()
    } else {
        format!("{bus}/{rule}")
    };
    format!("arn:aws:events:{region}:{account}:rule/{path}")
}

pub fn account_of(arn: &str) -> &str {
    arn.split(':').nth(4).unwrap_or_default()
}

/// The statements of a resource policy, for display.
pub fn permissions(policy: Option<&str>) -> Vec<Permission> {
    let Some(doc) = policy.and_then(|p| serde_json::from_str::<Value>(p).ok()) else {
        return vec![];
    };
    let statements = match doc.get("Statement") {
        Some(Value::Array(all)) => all.clone(),
        Some(one) => vec![one.clone()],
        None => vec![],
    };
    statements
        .iter()
        .map(|s| {
            let principal = match s.get("Principal") {
                Some(Value::String(p)) => p.clone(),
                Some(Value::Object(p)) => p
                    .values()
                    .flat_map(|v| match v {
                        Value::String(x) => vec![x.clone()],
                        Value::Array(all) => all
                            .iter()
                            .filter_map(|x| x.as_str().map(str::to_owned))
                            .collect(),
                        _ => vec![],
                    })
                    .collect::<Vec<_>>()
                    .join(", "),
                _ => String::new(),
            };
            let source_arn = s
                .get("Condition")
                .and_then(Value::as_object)
                .into_iter()
                .flat_map(|c| c.values())
                .filter_map(Value::as_object)
                .flat_map(|tests| tests.iter())
                .find(|(k, _)| k.eq_ignore_ascii_case("aws:sourcearn"))
                .and_then(|(_, v)| v.as_str().map(str::to_owned));
            Permission {
                sid: s.get("Sid").and_then(Value::as_str).map(str::to_owned),
                principal,
                source_arn,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::io::Write;

    use super::*;

    /// A zip as Python's zipfile writes it, stored, with these files.
    fn zip(files: &[&str]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut central = Vec::new();
        for name in files {
            let offset = out.len() as u32;
            let body = b"x";
            let head = |sig: u32, central: bool| {
                let mut h = Vec::new();
                h.write_all(&sig.to_le_bytes()).ok();
                if central {
                    h.write_all(&[20, 0]).ok();
                }
                h.write_all(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0]).ok();
                h.write_all(&0u32.to_le_bytes()).ok();
                h.write_all(&(body.len() as u32).to_le_bytes()).ok();
                h.write_all(&(body.len() as u32).to_le_bytes()).ok();
                h.write_all(&(name.len() as u16).to_le_bytes()).ok();
                h.write_all(&[0, 0]).ok();
                if central {
                    // Comment length, disk, internal and external attributes.
                    h.write_all(&[0; 6]).ok();
                    h.write_all(&0u32.to_le_bytes()).ok();
                    h.write_all(&offset.to_le_bytes()).ok();
                }
                h.write_all(name.as_bytes()).ok();
                h
            };
            out.extend(head(0x0403_4b50, false));
            out.extend(body);
            central.extend(head(0x0201_4b50, true));
        }
        let at = out.len() as u32;
        out.extend(&central);
        out.extend(0x0605_4b50u32.to_le_bytes());
        out.extend([0, 0, 0, 0]);
        out.extend((files.len() as u16).to_le_bytes());
        out.extend((files.len() as u16).to_le_bytes());
        out.extend((central.len() as u32).to_le_bytes());
        out.extend(at.to_le_bytes());
        out.extend([0, 0]);
        out
    }

    #[test]
    fn reads_the_names_of_a_zip() {
        let bytes = zip(&["app.py", "lib/util.py", "src/"]);
        let names = zip_names(&bytes, 0);
        assert_eq!(
            names,
            Ok(Some(vec![
                "app.py".into(),
                "lib/util.py".into(),
                "src/".into()
            ]))
        );
        // Only the end of the file, as read from S3.
        let tail = &bytes[10..];
        assert_eq!(zip_names(tail, 10), names);
        // The names start before the part that was read.
        let short = &bytes[bytes.len() - 30..];
        assert_eq!(zip_names(short, (bytes.len() - 30) as u64), Ok(None));
        assert_eq!(
            zip_names(b"not a zip at all, but long enough", 0),
            Err(NotZip)
        );
        assert_eq!(zip_names(b"PK", 0), Err(NotZip));
        let mut broken = bytes.clone();
        let at = broken.len() - 6;
        broken[at] = 1;
        assert_eq!(zip_names(&broken, 0), Err(NotZip));
    }

    #[test]
    fn finds_the_handler_file() {
        assert_eq!(
            handler_files("python3.12", "app.handler"),
            Some(vec!["app.py".into(), "app/__init__.py".into()])
        );
        assert_eq!(
            handler_files("python3.13", "pkg.mod.run"),
            Some(vec!["pkg/mod.py".into(), "pkg/mod/__init__.py".into()])
        );
        assert_eq!(
            handler_files("nodejs22.x", "src/index.handler"),
            Some(vec![
                "src/index.js".into(),
                "src/index.mjs".into(),
                "src/index.cjs".into()
            ])
        );
        for bad in ["handler", ".handler", "app.", ""] {
            assert_eq!(handler_files("python3.12", bad), None, "{bad}");
        }
    }

    #[test]
    fn checks_names() {
        assert!(is_function_name("orders-api_2"));
        for bad in ["", "a b", "a.b", &"x".repeat(65)] {
            assert!(!is_function_name(bad), "{bad}");
        }
        assert!(is_environment_name("MODE") && is_environment_name("a1_"));
        for bad in ["1bad", "A", "a-b", "", "é1"] {
            assert!(!is_environment_name(bad), "{bad}");
        }
        assert!(runnable(Some("python3.12")) && !runnable(Some("provided.al2023")));
        assert!(!runnable(None));
    }

    #[test]
    fn knows_who_lambda_trusts() {
        let trust = |service: &str| {
            format!(
                r#"%7B%22Version%22%3A%222012-10-17%22%2C%22Statement%22%3A%5B%7B%22Effect%22%3A%22Allow%22%2C%22Principal%22%3A%7B%22Service%22%3A%22{service}%22%7D%2C%22Action%22%3A%22sts%3AAssumeRole%22%7D%5D%7D"#
            )
        };
        assert!(trusts_lambda(&trust("lambda.amazonaws.com")));
        assert!(!trusts_lambda(&trust("ec2.amazonaws.com")));
        let list = r#"{"Statement":{"Effect":"Allow","Principal":{"Service":["ec2.amazonaws.com","lambda.amazonaws.com"]},"Action":["sts:AssumeRole"]}}"#;
        assert!(trusts_lambda(list));
        let deny = r#"{"Statement":[{"Effect":"Deny","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}"#;
        assert!(!trusts_lambda(deny));
        assert!(!trusts_lambda("nope"));
    }

    #[test]
    fn names_rules_and_permissions() {
        let f = "arn:aws:lambda:us-east-1:000000000000:function:f";
        assert_eq!(
            rule_arn(f, "default", "r"),
            "arn:aws:events:us-east-1:000000000000:rule/r"
        );
        assert_eq!(
            rule_arn(f, "shop", "r"),
            "arn:aws:events:us-east-1:000000000000:rule/shop/r"
        );
        let policy = r#"{"Statement":[{"Sid":"ev","Effect":"Allow","Principal":{"Service":"events.amazonaws.com"},"Action":"lambda:InvokeFunction","Resource":"x","Condition":{"ArnLike":{"AWS:SourceArn":"arn:aws:events:us-east-1:000000000000:rule/ok"}}},{"Effect":"Allow","Principal":"*","Action":"lambda:*"}]}"#;
        assert_eq!(
            permissions(Some(policy)),
            vec![
                Permission {
                    sid: Some("ev".into()),
                    principal: "events.amazonaws.com".into(),
                    source_arn: Some("arn:aws:events:us-east-1:000000000000:rule/ok".into()),
                },
                Permission {
                    sid: None,
                    principal: "*".into(),
                    source_arn: None,
                },
            ]
        );
        assert!(permissions(None).is_empty());
    }
}
