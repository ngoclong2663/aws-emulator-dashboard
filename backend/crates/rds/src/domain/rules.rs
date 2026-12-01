//! Pure rules, the same as in `web/src/features/rds/schemas/rds-schemas.ts`.

fn is_name(text: &str, max: usize, extra: &str) -> bool {
    (1..=max).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_alphabetic())
        && text
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || extra.contains(c))
}

pub fn is_identifier(text: &str) -> bool {
    is_name(text, 63, "-")
}

/// Parameter groups also have dots ("default.postgres18").
pub fn is_parameter_group(text: &str) -> bool {
    is_name(text, 255, "-.")
}

pub fn is_vpc_id(text: &str) -> bool {
    text.strip_prefix("vpc-").is_some_and(|hex| {
        (8..=17).contains(&hex.len())
            && hex
                .chars()
                .all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
    })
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
    }
}
