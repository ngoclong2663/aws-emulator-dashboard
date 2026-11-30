//! Pure Secrets Manager rules, unit tested.

use super::Tag;

pub fn validate_name(name: &str) -> Result<(), &'static str> {
    if name.is_empty() {
        return Err("Enter a secret name");
    }
    if name.len() > 512 {
        return Err("At most 512 characters");
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || "/_+=.@!-".contains(c))
    {
        return Err("Use letters, digits and / _ + = . @ ! -");
    }
    Ok(())
}

pub fn validate_tags(tags: &[Tag]) -> Result<(), &'static str> {
    if tags.len() > 50 {
        return Err("At most 50 tags");
    }
    if tags.iter().any(|t| t.key.is_empty()) {
        return Err("Enter a key");
    }
    if tags
        .iter()
        .any(|t| t.key.len() > 128 || t.value.len() > 256)
    {
        return Err("A tag key has at most 128 characters and a value 256");
    }
    Ok(())
}

/// Keys to untag when `wanted` replaces `current`.
pub fn removed_tag_keys(current: &[Tag], wanted: &[Tag]) -> Vec<String> {
    current
        .iter()
        .filter(|c| !wanted.iter().any(|w| w.key == c.key))
        .map(|c| c.key.clone())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tag(key: &str) -> Tag {
        Tag {
            key: key.into(),
            value: "v".into(),
        }
    }

    #[test]
    fn validates_names() {
        assert!(validate_name("app/dev/db_1+=.@!-").is_ok());
        for bad in ["", "a b", "é", "a:b", "a#b"] {
            assert!(validate_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn untags_only_what_is_gone() {
        assert_eq!(
            removed_tag_keys(&[tag("a"), tag("b")], &[tag("b"), tag("c")]),
            ["a"]
        );
        assert!(removed_tag_keys(&[tag("a")], &[tag("a")]).is_empty());
    }

    #[test]
    fn tags_need_keys() {
        assert!(validate_tags(&[tag("a")]).is_ok());
        assert!(validate_tags(&[tag("")]).is_err());
    }
}
