//! Pure rules, unit tested.

use std::collections::HashSet;

use shared::zod::js_trim;

use super::{Alias, Key, KeyMetadata};

/// Rotation applies to symmetric encryption keys made by KMS that are enabled or disabled.
pub fn rotation_applies(m: &KeyMetadata) -> bool {
    m.spec == "SYMMETRIC_DEFAULT"
        && matches!(m.state.as_str(), "Enabled" | "Disabled")
        && m.origin == "AWS_KMS"
}

pub fn key_of(m: &KeyMetadata, mut aliases: Vec<String>, rotation: Option<bool>) -> Key {
    aliases.sort();
    Key {
        id: m.key_id.clone(),
        arn: m.arn.clone(),
        aliases,
        description: m.description.clone(),
        state: m.state.clone(),
        manager: if m.manager == "AWS" {
            "AWS"
        } else {
            "CUSTOMER"
        }
        .to_owned(),
        spec: m.spec.clone(),
        usage: m.usage.clone(),
        origin: m.origin.clone(),
        multi_region: m.multi_region,
        created_at: m.created_at.clone(),
        deletion_date: m.deletion_date.clone(),
        rotation,
    }
}

/// By first alias (keys without one last), then ID.
pub fn sort_keys(keys: &mut [Key]) {
    let first = |k: &Key| k.aliases.first().cloned().unwrap_or_else(|| "~".into());
    keys.sort_by(|x, y| first(x).cmp(&first(y)).then_with(|| x.id.cmp(&y.id)));
}

/// Every name a service may report the key by: its ID, ARN, alias names and alias ARNs.
pub fn names_of(m: &KeyMetadata, aliases: &[Alias]) -> HashSet<String> {
    let all = [m.key_id.clone(), m.arn.clone()]
        .into_iter()
        .chain(aliases.iter().flat_map(|a| [a.name.clone(), a.arn.clone()]));
    all.filter(|n| !n.is_empty()).collect()
}

/// Whether a reported key is this one. A resource that names no key but is encrypted reports the
/// service's AWS managed key (alias/aws/s3…), which only that key's alias matches.
pub fn uses(reported: Option<&str>, names: &HashSet<String>) -> bool {
    reported.is_some_and(|r| !r.is_empty() && names.contains(r))
}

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

fn sextet(c: u8) -> Option<u32> {
    match c {
        b'A'..=b'Z' => Some(u32::from(c - b'A')),
        b'a'..=b'z' => Some(u32::from(c - b'a') + 26),
        b'0'..=b'9' => Some(u32::from(c - b'0') + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

/// Base64 as Node's `Buffer.from(text, "base64")` reads it: padding optional, a last lone
/// character dropped, anything outside the alphabet skipped.
pub fn decode_base64(text: &str) -> Vec<u8> {
    let text = text.split('=').next().unwrap_or_default();
    let values: Vec<u32> = text.bytes().filter_map(sextet).collect();
    let mut out = Vec::with_capacity(values.len() * 3 / 4);
    for chunk in values.chunks(4) {
        let n = chunk
            .iter()
            .enumerate()
            .fold(0u32, |n, (i, v)| n | (v << (18 - 6 * i)));
        let bytes = [(n >> 16) as u8, (n >> 8) as u8, n as u8];
        let keep = match chunk.len() {
            4 => 3,
            3 => 2,
            2 => 1,
            _ => 0,
        };
        out.extend_from_slice(&bytes[..keep]);
    }
    out
}

/// The data as UTF-8 (a leading byte order mark dropped, as `TextDecoder` does), or None.
pub fn text_of(data: &[u8]) -> Option<String> {
    let text = std::str::from_utf8(data).ok()?;
    Some(text.strip_prefix('\u{feff}').unwrap_or(text).to_owned())
}

/// The first line of an AWS message, trimmed.
pub fn first_line(message: &str) -> String {
    js_trim(message.split('\n').next().unwrap_or_default()).to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(spec: &str, state: &str, origin: &str) -> KeyMetadata {
        KeyMetadata {
            key_id: "k".into(),
            arn: "arn:aws:kms:us-east-1:000000000000:key/k".into(),
            spec: spec.into(),
            state: state.into(),
            origin: origin.into(),
            ..KeyMetadata::default()
        }
    }

    #[test]
    fn rotation_only_where_it_applies() {
        assert!(rotation_applies(&meta(
            "SYMMETRIC_DEFAULT",
            "Enabled",
            "AWS_KMS"
        )));
        assert!(rotation_applies(&meta(
            "SYMMETRIC_DEFAULT",
            "Disabled",
            "AWS_KMS"
        )));
        assert!(!rotation_applies(&meta(
            "SYMMETRIC_DEFAULT",
            "PendingDeletion",
            "AWS_KMS"
        )));
        assert!(!rotation_applies(&meta("RSA_2048", "Enabled", "AWS_KMS")));
        assert!(!rotation_applies(&meta("HMAC_256", "Enabled", "AWS_KMS")));
        assert!(!rotation_applies(&meta(
            "SYMMETRIC_DEFAULT",
            "Enabled",
            "EXTERNAL"
        )));
    }

    #[test]
    fn sorts_by_first_alias_then_id() {
        let key = |id: &str, aliases: &[&str]| {
            let m = KeyMetadata {
                key_id: id.into(),
                ..KeyMetadata::default()
            };
            key_of(&m, aliases.iter().map(|a| a.to_string()).collect(), None)
        };
        let mut keys = vec![
            key("b", &[]),
            key("a", &[]),
            key("c", &["alias/z", "alias/b"]),
            key("d", &["alias/aws/s3"]),
        ];
        sort_keys(&mut keys);
        let ids: Vec<&str> = keys.iter().map(|k| k.id.as_str()).collect();
        assert_eq!(ids, ["d", "c", "a", "b"]);
        assert_eq!(keys[1].aliases, ["alias/b", "alias/z"]);
        assert_eq!(keys[0].manager, "CUSTOMER");
    }

    #[test]
    fn matches_every_name_of_the_key() {
        let m = meta("SYMMETRIC_DEFAULT", "Enabled", "AWS_KMS");
        let aliases = [Alias {
            name: "alias/aws/s3".into(),
            arn: "arn:aws:kms:us-east-1:000000000000:alias/aws/s3".into(),
            target_key_id: Some("k".into()),
        }];
        let names = names_of(&m, &aliases);
        for reported in [
            "k",
            "arn:aws:kms:us-east-1:000000000000:key/k",
            "alias/aws/s3",
            "arn:aws:kms:us-east-1:000000000000:alias/aws/s3",
        ] {
            assert!(uses(Some(reported), &names), "{reported}");
        }
        for other in [Some("alias/aws/sqs"), Some(""), Some("other"), None] {
            assert!(!uses(other, &names), "{other:?}");
        }
        // A key without the alias doesn't match the implied AWS managed key.
        let plain = names_of(&m, &[]);
        assert!(!uses(Some("alias/aws/s3"), &plain));
        assert!(!names_of(&KeyMetadata::default(), &[]).contains(""));
    }

    #[test]
    fn encodes_and_decodes_as_javascript() {
        assert_eq!(
            encode_component("a b/c?d=é&(x)!~*'"),
            "a%20b%2Fc%3Fd%3D%C3%A9%26(x)!~*'"
        );
        for (text, hex) in [
            ("QUJDR", "414243"),
            ("QUJDRA", "41424344"),
            ("QUJDRA=", "41424344"),
            ("QUJDREU", "4142434445"),
            ("QQ", "41"),
            ("Q", ""),
            ("QUJD==", "414243"),
        ] {
            let got: String = decode_base64(text)
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect();
            assert_eq!(got, hex, "{text}");
        }
        assert_eq!(text_of(b"\xef\xbb\xbfhi").as_deref(), Some("hi"));
        assert_eq!(text_of(&[0xc3]), None);
        assert_eq!(first_line(" a \nb"), "a");
    }
}
