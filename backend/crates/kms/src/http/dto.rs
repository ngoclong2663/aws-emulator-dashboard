//! The checks of `web/src/features/kms/schemas/kms-schemas.ts`, with the same messages.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim, length},
};

use crate::domain::Context;

/// A key ID, a key ARN, an alias name or an alias ARN.
static KEY_REF: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_/:.-]{1,2048}$").expect("valid regex"));
static BASE64: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9+/]+={0,2}$").expect("valid regex"));

fn key_ref(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    let found = issues.string(m, field);
    if let Some(k) = &found {
        issues.check(KEY_REF.is_match(k), field, "Not a key ID, key ARN or alias");
    }
    found
}

/// Pairs of text that must be given again, exactly, to decrypt. Its own count is checked when its
/// pairs have no type error.
fn context(issues: &mut Issues, m: &Map<String, Value>) -> Context {
    let mut own = Issues::default();
    let mut found = Context::new();
    match m.get("context") {
        None => {}
        Some(Value::Object(pairs)) => {
            for (k, v) in pairs {
                if k.is_empty() || length(k) > 2048 {
                    own.fatal("context", "Invalid key in record");
                    continue;
                }
                match v {
                    Value::String(s) => {
                        let message = "Too big: expected string to have <=2048 characters";
                        own.check(length(s) <= 2048, "context", message);
                        found.insert(k.clone(), s.clone());
                    }
                    other => own.fatal("context", zod::expected("string", Some(other))),
                }
            }
            if !own.aborted() {
                own.check(pairs.len() <= 64, "context", "At most 64 pairs");
            }
        }
        other => own.fatal("context", zod::expected("record", other)),
    }
    issues.nest("context", own);
    found
}

pub fn key_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let id = key_ref(&mut issues, m, "id");
    issues.finish()?;
    Ok(id.unwrap_or_default())
}

#[derive(Debug)]
pub struct EncryptRequest {
    pub key_id: String,
    pub plaintext: String,
    pub context: Context,
}

pub fn encrypt(body: Option<&Value>) -> Result<EncryptRequest, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let key_id = key_ref(&mut issues, m, "keyId");
    let plaintext = issues.string(m, "plaintext");
    if let Some(p) = &plaintext {
        issues.check(!p.is_empty(), "plaintext", "Enter some text");
        let message = "At most 4,096 bytes: use a data key for more";
        issues.check(p.len() <= 4096, "plaintext", message);
    }
    let context = context(&mut issues, m);
    issues.finish()?;
    Ok(EncryptRequest {
        key_id: key_id.unwrap_or_default(),
        plaintext: plaintext.unwrap_or_default(),
        context,
    })
}

#[derive(Debug)]
pub struct DecryptRequest {
    /// Trimmed.
    pub ciphertext: String,
    pub context: Context,
}

pub fn decrypt(body: Option<&Value>) -> Result<DecryptRequest, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let ciphertext = issues
        .string(m, "ciphertext")
        .map(|c| js_trim(&c).to_owned());
    if let Some(c) = &ciphertext {
        issues.check(!c.is_empty(), "ciphertext", "Paste a ciphertext");
        issues.check(BASE64.is_match(c), "ciphertext", "A ciphertext is base64");
        let message = "Too long for a KMS ciphertext";
        issues.check(length(c) <= 8192, "ciphertext", message);
    }
    let context = context(&mut issues, m);
    issues.finish()?;
    Ok(DecryptRequest {
        ciphertext: ciphertext.unwrap_or_default(),
        context,
    })
}

#[derive(Debug)]
pub struct DataKeyRequest {
    pub key_id: String,
    pub spec: String,
    pub context: Context,
}

pub fn data_key(body: Option<&Value>) -> Result<DataKeyRequest, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let key_id = key_ref(&mut issues, m, "keyId");
    let spec = match m.get("spec") {
        None => Some("AES_256".to_owned()),
        Some(_) => issues.one_of(m, "spec", &["AES_256", "AES_128"]),
    };
    let context = context(&mut issues, m);
    issues.finish()?;
    Ok(DataKeyRequest {
        key_id: key_id.unwrap_or_default(),
        spec: spec.unwrap_or_default(),
        context,
    })
}

/// `{ id, enabled }`, for the key's state.
pub fn key_state(body: Option<&Value>) -> Result<(String, bool), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = key_ref(&mut issues, m, "id");
    let enabled = issues.boolean(m, "enabled");
    issues.finish()?;
    Ok((id.unwrap_or_default(), enabled.unwrap_or_default()))
}

/// `{ id, enabled, periodDays? }`.
pub fn rotation(body: Option<&Value>) -> Result<(String, bool, Option<i64>), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = key_ref(&mut issues, m, "id");
    let enabled = issues.boolean(m, "enabled");
    let period = issues.opt_int(m, "periodDays");
    if let Some(p) = period {
        issues.check(p >= 90, "periodDays", "At least 90 days");
        issues.check(p <= 2560, "periodDays", "At most 2,560 days");
    }
    issues.finish()?;
    Ok((id.unwrap_or_default(), enabled.unwrap_or_default(), period))
}

/// `{ id }`.
pub fn rotate(body: Option<&Value>) -> Result<String, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = key_ref(&mut issues, m, "id");
    issues.finish()?;
    Ok(id.unwrap_or_default())
}

/// `{ id, days }`.
pub fn deletion(body: Option<&Value>) -> Result<(String, i64), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = key_ref(&mut issues, m, "id");
    let days = issues.int(m, "days");
    if let Some(d) = days {
        issues.check(d >= 7, "days", "At least 7 days");
        issues.check(d <= 30, "days", "At most 30 days");
    }
    issues.finish()?;
    Ok((id.unwrap_or_default(), days.unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn refusal(e: AppError) -> (String, Value) {
        (e.message, *e.details.unwrap_or_default())
    }

    fn many(extra: Value) -> Value {
        let mut pairs = extra.as_object().cloned().unwrap_or_default();
        for i in 0..65 {
            pairs.insert(format!("k{i}"), json!("v"));
        }
        Value::Object(pairs)
    }

    /// Answers checked against the Zod schema itself.
    #[test]
    fn refuses_as_zod() {
        let enc = |v: Value| refusal(encrypt(Some(&v)).expect_err("refused"));
        assert_eq!(
            enc(json!({ "keyId": "a b", "plaintext": "", "context": { "": 1 } })),
            (
                "Not a key ID, key ARN or alias".into(),
                json!({ "fields": { "keyId": ["Not a key ID, key ARN or alias"], "plaintext": ["Enter some text"], "context": ["Invalid key in record"] } })
            )
        );
        assert_eq!(
            enc(json!({ "keyId": "k", "plaintext": "x".repeat(4097), "context": many(json!({})) }))
                .1,
            json!({ "fields": { "plaintext": ["At most 4,096 bytes: use a data key for more"], "context": ["At most 64 pairs"] } })
        );
        assert_eq!(
            enc(json!({ "keyId": "k", "plaintext": "x", "context": many(json!({ "": "v" })) })).1,
            json!({ "fields": { "context": ["Invalid key in record"] } })
        );
        assert_eq!(
            enc(json!({ "keyId": "k", "plaintext": "x", "context": many(json!({ "a": "v".repeat(2049) })) })).1,
            json!({ "fields": { "context": ["Too big: expected string to have <=2048 characters", "At most 64 pairs"] } })
        );
        assert_eq!(
            enc(json!({ "keyId": "k", "plaintext": "x", "context": [] })).1,
            json!({ "fields": { "context": ["Invalid input: expected record, received array"] } })
        );
        let dec = |v: Value| refusal(decrypt(Some(&v)).expect_err("refused")).1;
        assert_eq!(
            dec(json!({ "ciphertext": "  ab!c  " })),
            json!({ "fields": { "ciphertext": ["A ciphertext is base64"] } })
        );
        assert_eq!(
            dec(json!({ "ciphertext": "   " })),
            json!({ "fields": { "ciphertext": ["Paste a ciphertext", "A ciphertext is base64"] } })
        );
        assert_eq!(
            decrypt(Some(&json!({ "ciphertext": " QUJD " })))
                .ok()
                .map(|d| d.ciphertext)
                .as_deref(),
            Some("QUJD")
        );
        assert_eq!(
            refusal(
                data_key(Some(&json!({ "keyId": "k", "spec": "AES_512" }))).expect_err("refused")
            )
            .1,
            json!({ "fields": { "spec": ["Invalid option: expected one of \"AES_256\"|\"AES_128\""] } })
        );
        assert_eq!(
            refusal(
                rotation(Some(
                    &json!({ "id": "k", "enabled": "yes", "periodDays": 30 })
                ))
                .expect_err("refused")
            )
            .1,
            json!({ "fields": { "enabled": ["Invalid input: expected boolean, received string"], "periodDays": ["At least 90 days"] } })
        );
        assert_eq!(
            refusal(deletion(Some(&json!({ "id": "k" }))).expect_err("refused")).1,
            json!({ "fields": { "days": ["Invalid input: expected number, received undefined"] } })
        );
    }
}
