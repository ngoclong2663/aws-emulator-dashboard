use std::collections::BTreeMap;

use serde::Deserialize;
use serde_json::Value;
use shared::error::AppError;
use validator::{Validate, ValidationError};

use crate::domain::{NewFunction, rules};

fn check(ok: bool, message: &'static str) -> Result<(), ValidationError> {
    if ok {
        Ok(())
    } else {
        Err(ValidationError::new("invalid").with_message(message.into()))
    }
}

fn is_name(name: &str) -> Result<(), ValidationError> {
    check(rules::is_function_name(name), "Not a function name")
}

fn is_arn(arn: &str) -> Result<(), ValidationError> {
    check(arn.starts_with("arn:") && arn.len() <= 2048, "Not an ARN")
}

fn is_small(event: &Value) -> Result<(), ValidationError> {
    let size = serde_json::to_vec(event)
        .map(|v| v.len())
        .unwrap_or_default();
    check(size <= rules::MAX_EVENT_BYTES, "The event is at most 1 MiB")
}

#[derive(Debug, Deserialize, Validate)]
pub struct FunctionQuery {
    #[serde(default)]
    #[validate(custom(function = is_name))]
    pub name: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct SourceQuery {
    #[serde(default)]
    #[validate(custom(function = is_arn))]
    pub arn: String,
}

#[derive(Debug, Deserialize, Validate)]
pub struct InvokeRequest {
    /// Any JSON. Missing is null.
    #[serde(default)]
    #[validate(custom(function = is_small))]
    pub event: Value,
}

/// The text fields of the create form, checked in a fixed order: the first problem is reported,
/// as the Next.js layer does.
pub fn new_function(fields: &BTreeMap<String, String>) -> Result<NewFunction, AppError> {
    let get = |k: &str| {
        fields
            .get(k)
            .map(|v| v.trim().to_owned())
            .unwrap_or_default()
    };
    let (name, runtime, handler, role) = (get("name"), get("runtime"), get("handler"), get("role"));
    if !rules::is_function_name(&name) {
        return Err(AppError::field(
            "name",
            "Enter 1 to 64 letters, digits, hyphens and underscores",
        ));
    }
    if runtime.is_empty() {
        return Err(AppError::field("runtime", "Choose a runtime"));
    }
    if handler.is_empty() || handler.len() > 128 || handler.chars().any(char::is_whitespace) {
        return Err(AppError::field(
            "handler",
            "Enter a handler, such as index.handler",
        ));
    }
    if !role.starts_with("arn:aws:iam::") || !role.contains(":role/") {
        return Err(AppError::field("role", "Choose a role"));
    }
    let number = |k: &str, default: i32, range: std::ops::RangeInclusive<i32>| {
        let raw = get(k);
        let value = if raw.is_empty() {
            Some(default)
        } else {
            raw.parse::<i32>().ok()
        };
        value.filter(|v| range.contains(v))
    };
    let Some(memory_mb) = number("memoryMb", 128, 128..=10_240) else {
        return Err(AppError::field("memoryMb", "Memory is 128 to 10,240 MB"));
    };
    let Some(timeout_seconds) = number("timeoutSeconds", 3, 1..=900) else {
        return Err(AppError::field(
            "timeoutSeconds",
            "The timeout is 1 to 900 seconds",
        ));
    };
    let description = get("description");
    if description.chars().count() > 256 {
        return Err(AppError::field("description", "At most 256 characters"));
    }
    let environment = environment(&get("environment"))?;
    Ok(NewFunction {
        name,
        runtime,
        handler,
        role,
        memory_mb,
        timeout_seconds,
        description,
        environment,
    })
}

fn environment(raw: &str) -> Result<BTreeMap<String, String>, AppError> {
    if raw.is_empty() {
        return Ok(BTreeMap::new());
    }
    let invalid = || {
        AppError::field(
            "environment",
            "Environment variables are a JSON object of names and texts",
        )
    };
    let Ok(Value::Object(all)) = serde_json::from_str::<Value>(raw) else {
        return Err(invalid());
    };
    let mut variables = BTreeMap::new();
    for (k, v) in all {
        let Value::String(v) = v else {
            return Err(invalid());
        };
        if !rules::is_environment_name(&k) {
            return Err(AppError::field(
                "environment",
                format!(
                    "{k} isn't a name AWS accepts: a letter, then letters, digits or underscores"
                ),
            ));
        }
        variables.insert(k, v);
    }
    if rules::environment_bytes(&variables) > rules::MAX_ENVIRONMENT_BYTES {
        return Err(AppError::field(
            "environment",
            "Environment variables are at most 4 KB together",
        ));
    }
    Ok(variables)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form(extra: &[(&str, &str)]) -> BTreeMap<String, String> {
        let mut f: BTreeMap<String, String> = [
            ("name", "orders"),
            ("runtime", "python3.12"),
            ("handler", "app.handler"),
            ("role", "arn:aws:iam::000000000000:role/fn"),
        ]
        .iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        for (k, v) in extra {
            f.insert(k.to_string(), v.to_string());
        }
        f
    }

    fn field_of(result: Result<NewFunction, AppError>) -> String {
        result.err().map(|e| format!("{e:?}")).unwrap_or_default()
    }

    #[test]
    fn checks_the_form_in_order() {
        let ok = new_function(&form(&[("environment", r#"{"MODE":"test"}"#)]));
        let ok = ok
            .ok()
            .map(|f| (f.memory_mb, f.timeout_seconds, f.environment.len()));
        assert_eq!(ok, Some((128, 3, 1)));
        for (extra, field) in [
            (("name", "a b"), "name"),
            (("runtime", ""), "runtime"),
            (("handler", "a b"), "handler"),
            (("role", "fn"), "role"),
            (("memoryMb", "64"), "memoryMb"),
            (("timeoutSeconds", "x"), "timeoutSeconds"),
            (("environment", r#"{"1bad":"x"}"#), "environment"),
            (("environment", r#"{"A1":2}"#), "environment"),
            (("environment", "[1]"), "environment"),
        ] {
            let found = field_of(new_function(&form(&[extra])));
            assert!(found.contains(field), "{extra:?}: {found}");
        }
        let big = format!(r#"{{"BIG":"{}"}}"#, "x".repeat(4100));
        assert!(field_of(new_function(&form(&[("environment", &big)]))).contains("4 KB"));
    }
}
