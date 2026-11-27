//! Pure S3 rules, unit tested.

use std::sync::LazyLock;

use regex::Regex;

static IPV4: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\d{1,3}(\.\d{1,3}){3}$").expect("valid regex"));

/// S3 general-purpose bucket naming rules. Messages match the console's form.
pub fn validate_bucket_name(name: &str) -> Result<(), &'static str> {
    if !(3..=63).contains(&name.len()) {
        return Err("Use 3 to 63 characters");
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-')
    {
        return Err("Use lowercase letters, digits, dots and hyphens only");
    }
    let edge = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    if !edge(name.chars().next()) || !edge(name.chars().last()) {
        return Err("Start and end with a letter or digit");
    }
    if name.contains("..") {
        return Err("No two dots in a row");
    }
    if IPV4.is_match(name) {
        return Err("Must not look like an IP address");
    }
    let reserved_prefix = ["xn--", "sthree-", "amzn-s3-demo-"]
        .iter()
        .any(|p| name.starts_with(p));
    let reserved_suffix = ["-s3alias", "--ol-s3", ".mrap", "--x-s3", "--table-s3"]
        .iter()
        .any(|s| name.ends_with(s));
    if reserved_prefix || reserved_suffix {
        return Err("This prefix or suffix is reserved by S3");
    }
    Ok(())
}

/// What kind of preview an object gets, from its content type and key.
pub enum PreviewKind {
    Image,
    Text { json: bool },
    None,
}

pub fn preview_kind(content_type: &str, key: &str) -> PreviewKind {
    let ct = content_type.to_ascii_lowercase();
    if [
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/gif",
        "image/webp",
        "image/avif",
        "image/svg+xml",
    ]
    .contains(&ct.as_str())
    {
        return PreviewKind::Image;
    }
    let text_type = ct.starts_with("text/")
        || [
            "application/json",
            "application/xml",
            "application/javascript",
            "application/x-yaml",
            "application/yaml",
            "application/toml",
            "application/x-sh",
            "application/sql",
            "application/csv",
        ]
        .contains(&ct.as_str())
        || ct.ends_with("+json")
        || ct.ends_with("+xml");
    let lower = key.to_ascii_lowercase();
    let text_ext = [
        ".txt", ".md", ".csv", ".tsv", ".log", ".json", ".yaml", ".yml", ".toml", ".xml", ".html",
        ".htm", ".css", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".sh", ".sql", ".env", ".ini",
        ".conf",
    ]
    .iter()
    .any(|e| lower.ends_with(e));
    if text_type || text_ext {
        PreviewKind::Text {
            json: ct.contains("json") || lower.ends_with(".json"),
        }
    } else {
        PreviewKind::None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_dns_style_names() {
        assert!(validate_bucket_name("my-app.assets-01").is_ok());
    }

    #[test]
    fn rejects_bad_names() {
        assert_eq!(validate_bucket_name("ab"), Err("Use 3 to 63 characters"));
        assert_eq!(
            validate_bucket_name("Bad_Name"),
            Err("Use lowercase letters, digits, dots and hyphens only")
        );
        assert_eq!(
            validate_bucket_name("-abc"),
            Err("Start and end with a letter or digit")
        );
        assert_eq!(validate_bucket_name("a..b"), Err("No two dots in a row"));
        assert_eq!(
            validate_bucket_name("192.168.1.1"),
            Err("Must not look like an IP address")
        );
        assert_eq!(
            validate_bucket_name("xn--abc"),
            Err("This prefix or suffix is reserved by S3")
        );
    }

    #[test]
    fn previews_by_type_and_extension() {
        assert!(matches!(
            preview_kind("image/png", "a.png"),
            PreviewKind::Image
        ));
        assert!(matches!(
            preview_kind("application/octet-stream", "c.json"),
            PreviewKind::Text { json: true }
        ));
        assert!(matches!(
            preview_kind("application/octet-stream", "big.bin"),
            PreviewKind::None
        ));
    }
}
