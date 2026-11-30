//! Pure Parameter Store rules, unit tested.

use super::{Export, ExportFormat, Tag};

fn starts_reserved(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.starts_with("aws") || lower.starts_with("ssm")
}

pub fn validate_name(name: &str) -> Result<(), &'static str> {
    let allowed = |c: char| c.is_ascii_alphanumeric() || "_.-/".contains(c);
    if name.is_empty() {
        return Err("Enter a parameter name");
    }
    if name.len() > 1011 {
        return Err("At most 1,011 characters");
    }
    if !name.chars().all(allowed) {
        return Err("Use letters, digits and . - _ /");
    }
    if name.contains('/') && !name.starts_with('/') {
        return Err("A name with a path starts with /");
    }
    if name.ends_with('/') || name.contains("//") {
        return Err("A name can't end with / or contain //");
    }
    if starts_reserved(name.strip_prefix('/').unwrap_or(name)) {
        return Err("Names can't start with aws or ssm");
    }
    Ok(())
}

pub fn validate_path(path: &str) -> Result<(), &'static str> {
    if path.starts_with('/') {
        Ok(())
    } else {
        Err("A path starts with /")
    }
}

pub fn validate_label(label: &str) -> Result<(), &'static str> {
    let allowed = |c: char| c.is_ascii_alphanumeric() || "_.-".contains(c);
    if label.is_empty() {
        return Err("Enter a label");
    }
    if label.len() > 100 {
        return Err("At most 100 characters");
    }
    if !label.chars().all(allowed) {
        return Err("Use letters, digits and . - _");
    }
    if label.starts_with(|c: char| c.is_ascii_digit()) || starts_reserved(label) {
        return Err("A label can't start with a digit, aws or ssm");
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

/// `/app/dev/db-url` under `/app/dev` → `db-url`.
pub fn relative_name<'a>(name: &'a str, path: &str) -> &'a str {
    let base = path.trim_end_matches('/');
    let rest = match name.strip_prefix(base) {
        Some(rest) if !base.is_empty() && rest.starts_with('/') => rest,
        _ => name,
    };
    rest.trim_start_matches('/')
}

pub fn env_name(relative: &str) -> String {
    let name: String = relative
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_uppercase()
            } else {
                '_'
            }
        })
        .collect();
    if name.starts_with(|c: char| c.is_ascii_digit()) {
        format!("_{name}")
    } else {
        name
    }
}

/// Plain when safe, otherwise double-quoted with `\ " $ `` ` and line breaks escaped.
pub fn env_value(value: &str) -> String {
    let safe = |c: char| c.is_ascii_alphanumeric() || "_./:@%+,=-".contains(c);
    if !value.is_empty() && value.chars().all(safe) {
        return value.to_owned();
    }
    let mut out = String::from("\"");
    for c in value.chars() {
        match c {
            '\\' | '"' | '$' | '`' => {
                out.push('\\');
                out.push(c);
            }
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            _ => out.push(c),
        }
    }
    out.push('"');
    out
}

/// `entries` are (name, value) pairs, sorted by name.
pub fn to_export(entries: &[(String, String)], path: &str, format: ExportFormat) -> Export {
    let quote = |text: &str| serde_json::Value::from(text).to_string();
    if format == ExportFormat::Json {
        let lines: Vec<String> = entries
            .iter()
            .map(|(n, v)| format!("  {}: {}", quote(relative_name(n, path)), quote(v)))
            .collect();
        let content = if lines.is_empty() {
            "{}\n".to_owned()
        } else {
            format!("{{\n{}\n}}\n", lines.join(",\n"))
        };
        return Export {
            content,
            count: entries.len(),
            duplicates: Vec::new(),
        };
    }
    let mut seen: Vec<String> = Vec::new();
    let mut duplicates: Vec<String> = Vec::new();
    let mut content = String::new();
    for (name, value) in entries {
        let key = env_name(relative_name(name, path));
        content.push_str(&format!("{key}={}\n", env_value(value)));
        if seen.contains(&key) && !duplicates.contains(&key) {
            duplicates.push(key.clone());
        }
        seen.push(key);
    }
    Export {
        content,
        count: entries.len(),
        duplicates,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, value: &str) -> (String, String) {
        (name.into(), value.into())
    }

    #[test]
    fn validates_names() {
        for ok in ["/app/dev/db-url", "flat", "/a", "/app/aws-key"] {
            assert!(validate_name(ok).is_ok(), "{ok}");
        }
        for bad in [
            "", "a b", "app/dev", "/app/", "/app//x", "/aws/x", "SSM-x", "/é",
        ] {
            assert!(validate_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn validates_labels() {
        assert!(validate_label("stable-1.0").is_ok());
        for bad in ["", "1bad", "awsx", "SSM", "a b", "a/b"] {
            assert!(validate_label(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn names_are_relative_to_whole_path_segments() {
        assert_eq!(relative_name("/app/dev/db", "/app/dev"), "db");
        assert_eq!(relative_name("/app/dev/db", "/app/dev/"), "db");
        assert_eq!(relative_name("/app/dev/db", "/"), "app/dev/db");
        assert_eq!(relative_name("/application/x", "/app"), "application/x");
        assert_eq!(relative_name("flat", "/"), "flat");
    }

    #[test]
    fn exports_env_safely() {
        let out = to_export(
            &[
                entry("/a/1st", "x"),
                entry("/a/db-url", "postgres://u:p@h/db"),
                entry("/a/pw", "a\"b$c`d\\e\nf"),
            ],
            "/a",
            ExportFormat::Env,
        );
        assert_eq!(
            out.content,
            "_1ST=x\nDB_URL=postgres://u:p@h/db\nPW=\"a\\\"b\\$c\\`d\\\\e\\nf\"\n"
        );
        assert_eq!(out.count, 3);
    }

    #[test]
    fn reports_colliding_variable_names() {
        let out = to_export(
            &[
                entry("/a/x-y", "1"),
                entry("/a/x.y", "2"),
                entry("/a/x_y", "3"),
            ],
            "/a",
            ExportFormat::Env,
        );
        assert_eq!(out.duplicates, ["X_Y"]);
    }

    #[test]
    fn exports_json_in_name_order() {
        let out = to_export(
            &[entry("/a/10", "\"q\""), entry("/a/9", "y")],
            "/a",
            ExportFormat::Json,
        );
        assert_eq!(
            out.content,
            "{\n  \"10\": \"\\\"q\\\"\",\n  \"9\": \"y\"\n}\n"
        );
        assert_eq!(to_export(&[], "/a", ExportFormat::Json).content, "{}\n");
    }
}
