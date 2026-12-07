//! Request checks that answer as the Zod schemas of the Next.js layer do: the same messages, in the
//! same order, and the same `details` (`fields` by first path element, `form` for the whole
//! request). The input is plain JSON, so a body that isn't an object is refused as Zod refuses it.
//!
//! As in Zod 4, a type error (a missing field, a string where a number goes, an unknown option)
//! stops the refinements of the objects around it; a failed check (a pattern, a length, a
//! refinement) doesn't.

use serde_json::{Map, Value, json};

use crate::error::AppError;

struct Issue {
    /// The first element of its path; None for the request as a whole.
    field: Option<String>,
    message: String,
    fatal: bool,
}

/// What is wrong with a request, in the order Zod finds it.
#[derive(Default)]
pub struct Issues(Vec<Issue>);

/// The type Zod reports a value as.
pub fn received(value: Option<&Value>) -> &'static str {
    match value {
        None => "undefined",
        Some(Value::Null) => "null",
        Some(Value::Bool(_)) => "boolean",
        Some(Value::Number(_)) => "number",
        Some(Value::String(_)) => "string",
        Some(Value::Array(_)) => "array",
        Some(Value::Object(_)) => "object",
    }
}

/// Zod's message for a value of the wrong type.
pub fn expected(kind: &str, value: Option<&Value>) -> String {
    format!(
        "Invalid input: expected {kind}, received {}",
        received(value)
    )
}

/// A string's length as JavaScript counts it (UTF-16 code units), as `.min()` and `.max()` do.
pub fn length(text: &str) -> usize {
    text.encode_utf16().count()
}

/// JavaScript's `trim()`: its white space includes U+FEFF and not U+0085.
pub fn js_trim(text: &str) -> &str {
    text.trim_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}')
}

/// A request body as `readJson` reads it: None when it is empty or not JSON.
pub fn body(bytes: &[u8]) -> Option<Value> {
    serde_json::from_slice(bytes).ok()
}

/// A query string as `Object.fromEntries(searchParams)` makes it: the last of a repeated name wins.
pub fn query(pairs: Vec<(String, String)>) -> Value {
    let mut map = Map::new();
    for (k, v) in pairs {
        map.insert(k, Value::String(v));
    }
    Value::Object(map)
}

/// A request's query string, as [`query`] makes it.
pub fn query_of(uri: &axum::http::Uri) -> Result<Value, AppError> {
    let pairs = axum::extract::Query::<Vec<(String, String)>>::try_from_uri(uri)
        .map_err(|e| AppError::form(e.body_text()))?;
    Ok(query(pairs.0))
}

/// The request as an object, or Zod's refusal of anything else.
pub fn object(input: Option<&Value>) -> Result<&Map<String, Value>, AppError> {
    match input {
        Some(Value::Object(m)) => Ok(m),
        other => {
            let mut issues = Issues::default();
            issues.form_fatal(expected("object", other));
            Err(issues.into_error())
        }
    }
}

/// A number JavaScript sees as an integer (5.0 is 5).
fn integer(value: &Value) -> Option<i64> {
    let n = value.as_number()?;
    n.as_i64().or_else(|| {
        let f = n.as_f64()?;
        (f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0).then_some(f as i64)
    })
}

impl Issues {
    /// A failed check of a field: later checks still run.
    pub fn add(&mut self, field: &str, message: impl Into<String>) {
        self.0.push(Issue {
            field: Some(field.to_owned()),
            message: message.into(),
            fatal: false,
        });
    }

    /// A type error in a field: the refinements of the objects around it don't run.
    pub fn fatal(&mut self, field: &str, message: impl Into<String>) {
        self.0.push(Issue {
            field: Some(field.to_owned()),
            message: message.into(),
            fatal: true,
        });
    }

    /// A refinement of the whole request that failed.
    pub fn form(&mut self, message: impl Into<String>) {
        self.0.push(Issue {
            field: None,
            message: message.into(),
            fatal: false,
        });
    }

    fn form_fatal(&mut self, message: impl Into<String>) {
        self.0.push(Issue {
            field: None,
            message: message.into(),
            fatal: true,
        });
    }

    /// `add` when `ok` is false.
    pub fn check(&mut self, ok: bool, field: &str, message: &str) {
        if !ok {
            self.add(field, message);
        }
    }

    /// Whether a type error was found: then refinements of the whole request don't run.
    pub fn aborted(&self) -> bool {
        self.0.iter().any(|i| i.fatal)
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// Moves another object's issues in, all under one field (an item of a list).
    pub fn nest(&mut self, field: &str, inner: Issues) {
        for i in inner.0 {
            self.0.push(Issue {
                field: Some(field.to_owned()),
                ..i
            });
        }
    }

    /// A required string; None (and a type error) for anything else.
    pub fn string(&mut self, m: &Map<String, Value>, field: &str) -> Option<String> {
        match m.get(field) {
            Some(Value::String(s)) => Some(s.clone()),
            other => {
                self.fatal(field, expected("string", other));
                None
            }
        }
    }

    /// An optional string: None when absent, and a type error for anything but a string.
    pub fn opt_string(&mut self, m: &Map<String, Value>, field: &str) -> Option<String> {
        match m.get(field) {
            None => None,
            Some(_) => self.string(m, field),
        }
    }

    pub fn boolean(&mut self, m: &Map<String, Value>, field: &str) -> Option<bool> {
        match m.get(field) {
            Some(Value::Bool(b)) => Some(*b),
            other => {
                self.fatal(field, expected("boolean", other));
                None
            }
        }
    }

    pub fn opt_boolean(&mut self, m: &Map<String, Value>, field: &str) -> Option<bool> {
        match m.get(field) {
            None => None,
            Some(_) => self.boolean(m, field),
        }
    }

    /// `z.number().int()`.
    pub fn int(&mut self, m: &Map<String, Value>, field: &str) -> Option<i64> {
        match m.get(field) {
            Some(v @ Value::Number(_)) => {
                let n = integer(v);
                if n.is_none() {
                    self.fatal(field, expected("int", Some(v)));
                }
                n
            }
            other => {
                self.fatal(field, expected("number", other));
                None
            }
        }
    }

    pub fn opt_int(&mut self, m: &Map<String, Value>, field: &str) -> Option<i64> {
        match m.get(field) {
            None => None,
            Some(_) => self.int(m, field),
        }
    }

    /// `z.enum([...])`.
    pub fn one_of(
        &mut self,
        m: &Map<String, Value>,
        field: &str,
        options: &[&str],
    ) -> Option<String> {
        match m.get(field).and_then(Value::as_str) {
            Some(s) if options.contains(&s) => Some(s.to_owned()),
            _ => {
                let all: Vec<String> = options.iter().map(|o| format!("\"{o}\"")).collect();
                self.fatal(
                    field,
                    format!("Invalid option: expected one of {}", all.join("|")),
                );
                None
            }
        }
    }

    /// `z.union([z.literal(""), <a string with checks>]).optional()`: None when absent or empty;
    /// the checks run on any other string, and anything else is Zod's "Invalid input".
    pub fn empty_or(
        &mut self,
        m: &Map<String, Value>,
        field: &str,
        checks: impl FnOnce(&str) -> Vec<&'static str>,
    ) -> Option<String> {
        match m.get(field) {
            None => None,
            Some(Value::String(s)) if s.is_empty() => Some(String::new()),
            Some(Value::String(s)) => {
                for message in checks(s) {
                    self.add(field, message);
                }
                Some(s.clone())
            }
            Some(_) => {
                self.fatal(field, "Invalid input");
                None
            }
        }
    }

    /// The refusal, or Ok when nothing is wrong.
    pub fn finish(self) -> Result<(), AppError> {
        if self.0.is_empty() {
            Ok(())
        } else {
            Err(self.into_error())
        }
    }

    fn into_error(self) -> AppError {
        let mut fields = Map::new();
        let mut form = Vec::new();
        let message = self.0.first().map(|i| i.message.clone());
        for i in self.0 {
            match i.field {
                Some(f) => {
                    let list = fields.entry(f).or_insert_with(|| json!([]));
                    if let Value::Array(all) = list {
                        all.push(Value::String(i.message));
                    }
                }
                None => form.push(Value::String(i.message)),
            }
        }
        let mut details = json!({ "fields": fields });
        if !form.is_empty() {
            details["form"] = Value::Array(form);
        }
        AppError::bad_request(
            "VALIDATION_FAILED",
            message.unwrap_or_else(|| "Request validation failed".into()),
        )
        .with_details(details)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn details(e: AppError) -> (String, Value) {
        (e.message, *e.details.unwrap_or_default())
    }

    #[test]
    fn refuses_what_is_not_an_object() {
        for (input, kind) in [
            (None, "undefined"),
            (Some(json!(null)), "null"),
            (Some(json!([])), "array"),
        ] {
            let Err(e) = object(input.as_ref()) else {
                panic!("accepted {kind}");
            };
            let message = format!("Invalid input: expected object, received {kind}");
            assert_eq!(
                details(e),
                (message.clone(), json!({ "fields": {}, "form": [message] }))
            );
        }
        assert!(body(b"").is_none());
        assert!(body(b"{x").is_none());
        assert_eq!(body(b"null"), Some(json!(null)));
    }

    #[test]
    fn answers_as_zod() {
        let input = json!({ "s": 1, "b": "x", "n": 1.5, "e": "C", "i": 5.0 });
        let m = input.as_object().unwrap();
        let mut issues = Issues::default();
        assert_eq!(issues.string(m, "s"), None);
        assert_eq!(issues.boolean(m, "b"), None);
        assert_eq!(issues.int(m, "n"), None);
        assert_eq!(issues.one_of(m, "e", &["A", "B"]), None);
        assert_eq!(issues.int(m, "i"), Some(5));
        assert_eq!(issues.opt_string(m, "missing"), None);
        assert!(issues.aborted());
        let (message, d) = details(issues.finish().unwrap_err());
        assert_eq!(message, "Invalid input: expected string, received number");
        assert_eq!(
            d,
            json!({ "fields": {
                "s": ["Invalid input: expected string, received number"],
                "b": ["Invalid input: expected boolean, received string"],
                "n": ["Invalid input: expected int, received number"],
                "e": ["Invalid option: expected one of \"A\"|\"B\""],
            } })
        );
        let mut checks = Issues::default();
        checks.add("a", "one");
        checks.add("a", "two");
        checks.form("whole");
        assert!(!checks.aborted());
        let (_, d) = details(checks.finish().unwrap_err());
        assert_eq!(
            d,
            json!({ "fields": { "a": ["one", "two"] }, "form": ["whole"] })
        );
        assert!(Issues::default().finish().is_ok());
    }

    #[test]
    fn counts_and_trims_as_javascript() {
        assert_eq!(length("a😀"), 3);
        assert_eq!(js_trim("\u{feff} a \n"), "a");
        assert_eq!(js_trim("\u{85}a"), "\u{85}a");
        assert_eq!(
            query(vec![("a".into(), "1".into()), ("a".into(), "2".into())]),
            json!({ "a": "2" })
        );
    }
}
