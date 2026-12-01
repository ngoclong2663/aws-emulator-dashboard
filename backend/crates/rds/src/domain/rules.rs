//! Pure rules, the same as in `web/src/features/rds/schemas/rds-schemas.ts`.

fn is_name(text: &str, max: usize, extra: &str) -> bool {
    (1..=max).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_alphabetic())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

fn is_hex(text: &str) -> bool {
    (8..=17).contains(&text.len())
        && text
            .chars()
            .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

pub fn is_identifier(text: &str) -> bool {
    is_name(text, 63, "-")
}

/// Parameter groups also have dots ("default.postgres18").
pub fn is_parameter_group(text: &str) -> bool {
    is_name(text, 255, "-.")
}

pub fn is_vpc_id(text: &str) -> bool {
    text.strip_prefix("vpc-").is_some_and(is_hex)
}

/// Of a new database or snapshot, which AWS keeps in lower case.
pub fn is_lower_name(text: &str) -> bool {
    is_name(text, 255, "-") && !text.chars().any(|c| c.is_ascii_uppercase())
}

/// Automated ones are called "rds:…".
pub fn is_snapshot(text: &str) -> bool {
    is_name(text, 255, "-:")
}

/// A user or database name.
pub fn is_word(text: &str) -> bool {
    is_name(text, usize::MAX, "_")
}

pub fn is_subnet_group(text: &str) -> bool {
    (1..=255).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_alphanumeric())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || " ._-".contains(c))
}

pub fn is_group_id(text: &str) -> bool {
    text.strip_prefix("sg-").is_some_and(is_hex)
}

pub fn is_version(text: &str) -> bool {
    (1..=40).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_digit())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

pub fn is_engine(text: &str) -> bool {
    (1..=63).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_lowercase())
        && text.chars().all(|c| c.is_ascii_lowercase() || c == '-')
}

/// "db.t3.micro"
pub fn is_class(text: &str) -> bool {
    let parts: Vec<_> = text.split('.').collect();
    let plain = |p: &&str| {
        !p.is_empty()
            && p.chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
    };
    parts.len() == 3 && parts[0] == "db" && parts.iter().all(plain)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_names() {
        for good in ["a", "my-db", "A1", &"a".repeat(63)] {
            assert!(is_identifier(good), "{good}");
        }
        for bad in ["", "1a", "-a", "a b", "a.b", "a_b", "é", &"a".repeat(64)] {
            assert!(!is_identifier(bad), "{bad}");
        }
        assert!(is_parameter_group("default.postgres18"));
        assert!(!is_parameter_group("a/b"));
        assert!(is_vpc_id("vpc-00000000000000799"));
        assert!(!is_vpc_id("vpc-x"));
        assert!(!is_vpc_id("subnet-00000000000000799"));
        assert!(is_class("db.t3.micro") && is_class("db.r6g.16xlarge"));
        assert!(!is_class("t3.micro") && !is_class("db.t3") && !is_class("db..a"));
        assert!(is_snapshot("rds:a-2026") && !is_snapshot(":a") && !is_snapshot("a b"));
        assert!(is_engine("aurora-postgresql") && !is_engine("a b") && !is_engine("-a"));
        assert!(is_version("13.23-rds.20260224") && !is_version("v1"));
    }
}
