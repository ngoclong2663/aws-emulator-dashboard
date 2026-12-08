//! Pure rules: the same as `web/src/server/cognito/*.ts` (the parts without calls).

use std::{collections::BTreeSet, sync::LazyLock};

use aws_lc_rs::{hmac, signature};
use base64::{
    Engine, alphabet,
    engine::{DecodePaddingMode, GeneralPurpose, GeneralPurposeConfig},
};
use regex::Regex;
use serde_json::{Map, Value};

use super::model::{Check, ClientRecord, DecodedToken, PasswordPolicy, PoolClient, check};

/// The triggers, in the order a sign-up and a sign-in meet them, with their labels.
pub const TRIGGER_LABELS: &[(&str, &str)] = &[
    ("PreSignUp", "Pre sign-up"),
    ("CustomMessage", "Custom message"),
    ("PostConfirmation", "Post confirmation"),
    ("PreAuthentication", "Pre authentication"),
    ("PreTokenGeneration", "Pre token generation"),
    ("PostAuthentication", "Post authentication"),
    ("UserMigration", "User migration"),
    ("DefineAuthChallenge", "Define auth challenge"),
    ("CreateAuthChallenge", "Create auth challenge"),
    (
        "VerifyAuthChallengeResponse",
        "Verify auth challenge response",
    ),
];

/// The triggers the console sets.
pub const TRIGGER_NAMES: &[&str] = &[
    "PreSignUp",
    "CustomMessage",
    "PostConfirmation",
    "PreAuthentication",
    "PreTokenGeneration",
    "PostAuthentication",
    "UserMigration",
];

pub const SUB_VARIABLE: &str = "${cognito-identity.amazonaws.com:sub}";

pub fn label_of(name: &str) -> Option<&'static str> {
    TRIGGER_LABELS
        .iter()
        .find(|(n, _)| *n == name)
        .map(|(_, l)| *l)
}

fn order_of(name: &str) -> usize {
    TRIGGER_LABELS
        .iter()
        .position(|(n, _)| *n == name)
        .unwrap_or(usize::MAX)
}

/// The pool's triggers, in the console's order: the Lambda config's known string fields, and
/// PreTokenGenerationConfig's function when PreTokenGeneration isn't set.
pub fn trigger_pairs(
    lambda: &[(String, String)],
    pre_token: Option<&str>,
) -> Vec<(String, String)> {
    let mut pairs: Vec<(String, String)> = lambda
        .iter()
        .filter(|(n, _)| label_of(n).is_some())
        .cloned()
        .collect();
    if let Some(arn) = pre_token.filter(|a| !a.is_empty())
        && !pairs.iter().any(|(n, _)| n == "PreTokenGeneration")
    {
        pairs.push(("PreTokenGeneration".to_owned(), arn.to_owned()));
    }
    pairs.sort_by_key(|(n, _)| order_of(n));
    pairs
}

/// "p-fn" from a function ARN: its seventh part, or the whole text.
pub fn function_name_of(arn: &str) -> String {
    arn.split(':').nth(6).unwrap_or(arn).to_owned()
}

fn unit_seconds(unit: &str) -> Option<i64> {
    match unit {
        "seconds" => Some(1),
        "minutes" => Some(60),
        "hours" => Some(3_600),
        "days" => Some(86_400),
        _ => None,
    }
}

/// A client's settings, without its secret.
pub fn client_of(c: &ClientRecord) -> PoolClient {
    let secs = |v: Option<i64>, unit: Option<&str>, fallback: i64, fallback_unit: &str| {
        unit_seconds(unit.unwrap_or(fallback_unit)).map(|u| v.unwrap_or(fallback) * u)
    };
    let has = |flow: &str| c.flows.iter().any(|f| f == flow);
    let sign_in = if has("ALLOW_USER_PASSWORD_AUTH") {
        Some("user")
    } else if has("ALLOW_ADMIN_USER_PASSWORD_AUTH") {
        Some("admin")
    } else {
        None
    };
    PoolClient {
        id: c.id.clone().unwrap_or_default(),
        name: c.name.clone().unwrap_or_default(),
        has_secret: c.secret.as_deref().is_some_and(|s| !s.is_empty()),
        flows: c.flows.clone(),
        oauth_flows: c.oauth_flows.clone(),
        scopes: c.scopes.clone(),
        callback_urls: c.callback_urls.clone(),
        access_seconds: secs(c.access_validity, c.access_unit.as_deref(), 60, "minutes"),
        id_seconds: secs(c.id_validity, c.id_unit.as_deref(), 60, "minutes"),
        refresh_seconds: secs(c.refresh_validity, c.refresh_unit.as_deref(), 30, "days"),
        sign_in: sign_in.map(str::to_owned),
    }
}

/// `asList`: a string or a list of strings as a list; anything else as nothing.
fn as_list(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Array(a)) => a.iter().map(js_string).collect(),
        _ => vec![],
    }
}

/// `String(v)` for the values a policy holds.
fn js_string(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "null".to_owned(),
        other => other.to_string(),
    }
}

/// A `*` and `?` pattern, matched on the whole value.
fn glob_match(pattern: &str, value: &str) -> bool {
    let mut out = String::from("^");
    for c in pattern.chars() {
        match c {
            '*' => out.push_str(".*"),
            '?' => out.push('.'),
            c => out.push_str(&regex::escape(&c.to_string())),
        }
    }
    out.push('$');
    Regex::new(&format!("(?s){out}")).is_ok_and(|r| r.is_match(value))
}

fn statements(policy: &str) -> Option<Vec<Value>> {
    let doc: Value = serde_json::from_str(policy).ok()?;
    match doc.get("Statement") {
        None | Some(Value::Null) => Some(vec![]),
        Some(Value::Array(a)) => Some(a.clone()),
        // `.some` on anything else throws in the console: nothing matches.
        Some(_) => None,
    }
}

fn str_field<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v.get(key).and_then(Value::as_str)
}

/// Whether a function's resource policy lets Cognito call it for this pool.
pub fn cognito_may_invoke(policy: Option<&str>, pool_arn: &str) -> bool {
    let Some(policy) = policy.filter(|p| !p.is_empty()) else {
        return false;
    };
    let Some(statements) = statements(policy) else {
        return false;
    };
    statements.iter().any(|s| {
        if str_field(s, "Effect") != Some("Allow") {
            return false;
        }
        let services = match s.get("Principal") {
            Some(Value::String(p)) => vec![p.clone()],
            Some(p @ Value::Object(_)) => as_list(p.get("Service")),
            _ => vec![],
        };
        if !services
            .iter()
            .any(|p| p == "cognito-idp.amazonaws.com" || p == "*")
        {
            return false;
        }
        let actions = as_list(s.get("Action"));
        if !actions
            .iter()
            .any(|a| a == "lambda:InvokeFunction" || a == "lambda:*" || a == "*")
        {
            return false;
        }
        let mut sources = Vec::new();
        if let Some(Value::Object(ops)) = s.get("Condition") {
            for (op, kv) in ops {
                let known = matches!(
                    op.as_str(),
                    "ArnLike" | "ArnEquals" | "StringLike" | "StringEquals"
                );
                if !known {
                    continue;
                }
                if let Value::Object(kv) = kv {
                    for (k, v) in kv {
                        if k.to_lowercase() == "aws:sourcearn" {
                            sources.extend(as_list(Some(v)));
                        }
                    }
                }
            }
        }
        sources.is_empty() || sources.iter().any(|p| glob_match(p, pool_arn))
    })
}

/// `n.toLocaleString("en-US")` for a whole number.
pub fn grouped(n: i64) -> String {
    let digits = n.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    if n < 0 { format!("-{out}") } else { out }
}

/// "14 days", "60 minutes", "1 hour".
pub fn duration_words(seconds: i64) -> String {
    let unit = |n: i64, w: &str| format!("{} {w}{}", grouped(n), if n == 1 { "" } else { "s" });
    if seconds % 86_400 == 0 {
        unit(seconds / 86_400, "day")
    } else if seconds % 3_600 == 0 {
        unit(seconds / 3_600, "hour")
    } else if seconds % 60 == 0 {
        unit(seconds / 60, "minute")
    } else {
        unit(seconds, "second")
    }
}

/// Node's `Buffer.from(text, "base64")`, for base64url too: padding optional, trailing bits kept.
fn b64(part: &str) -> Option<Vec<u8>> {
    const ENGINE: GeneralPurpose = GeneralPurpose::new(
        &alphabet::STANDARD,
        GeneralPurposeConfig::new()
            .with_decode_padding_mode(DecodePaddingMode::Indifferent)
            .with_decode_allow_trailing_bits(true),
    );
    let text: String = part
        .chars()
        .map(|c| match c {
            '-' => '+',
            '_' => '/',
            c => c,
        })
        .collect();
    ENGINE.decode(text.trim_end_matches('=')).ok()
}

/// A JWT's header and claims, without checking its signature.
pub fn decode_jwt(token: &str) -> Option<DecodedToken> {
    let parts: Vec<&str> = token.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let read = |p: &str| -> Option<Value> {
        let bytes = b64(p)?;
        serde_json::from_str(&String::from_utf8_lossy(&bytes)).ok()
    };
    Some(DecodedToken {
        header: read(parts[0])?,
        claims: read(parts[1])?,
    })
}

/// Why a token can't be checked before the pool's keys are read: not a JWT, or not RS256.
pub fn token_problem(token: &str) -> Option<String> {
    let Some(decoded) = decode_jwt(token) else {
        return Some("The token isn't a JWT".to_owned());
    };
    match decoded.header.get("alg") {
        Some(Value::String(alg)) if alg == "RS256" => None,
        None | Some(Value::Null) => {
            Some("The token is signed with no algorithm, not RS256".to_owned())
        }
        Some(alg) => Some(format!(
            "The token is signed with {}, not RS256",
            js_string(alg)
        )),
    }
}

/// Checks a token's RS256 signature against the pool's published keys (or why they couldn't be
/// read). None when it verifies, else why not.
pub fn signature_problem(
    token: &str,
    jwks: Result<&Value, &str>,
    jwks_url: &str,
) -> Option<String> {
    if let Some(problem) = token_problem(token) {
        return Some(problem);
    }
    let decoded = decode_jwt(token)?;
    let jwks = match jwks {
        Ok(v) => v,
        Err(e) => return Some(format!("The pool's keys couldn't be read: {e}")),
    };
    let kid = decoded.header.get("kid").filter(|k| !k.is_null());
    let jwk = jwks.get("keys").and_then(Value::as_array).and_then(|keys| {
        keys.iter()
            .find(|k| k.get("kid").filter(|k| !k.is_null()) == kid)
    });
    let Some(jwk) = jwk else {
        let kid = kid.map_or_else(|| "(none)".to_owned(), js_string);
        return Some(format!("No key with kid {kid} at {jwks_url}"));
    };
    let parts: Vec<&str> = token.split('.').collect();
    let n = str_field(jwk, "n").and_then(b64);
    let e = str_field(jwk, "e").and_then(b64);
    let sig = b64(parts[2]).unwrap_or_default();
    let message = format!("{}.{}", parts[0], parts[1]);
    let ok = match (n, e) {
        (Some(n), Some(e)) => signature::RsaPublicKeyComponents { n: &n, e: &e }
            .verify(
                &signature::RSA_PKCS1_2048_8192_SHA256,
                message.as_bytes(),
                &sig,
            )
            .is_ok(),
        _ => false,
    };
    (!ok).then(|| "The signature doesn't match the pool's key".to_owned())
}

/// SECRET_HASH: base64(HMAC-SHA256(secret, username + client ID)).
pub fn secret_hash(secret: &str, username: &str, client_id: &str) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, secret.as_bytes());
    let tag = hmac::sign(&key, format!("{username}{client_id}").as_bytes());
    base64::engine::general_purpose::STANDARD.encode(tag.as_ref())
}

/// The pool's password policy in words: "at least 8 characters, a number".
pub fn policy_text(p: &PasswordPolicy) -> String {
    let mut parts = vec![format!("at least {} characters", p.min_length)];
    if p.require_lowercase {
        parts.push("a lowercase letter".into());
    }
    if p.require_uppercase {
        parts.push("an uppercase letter".into());
    }
    if p.require_numbers {
        parts.push("a number".into());
    }
    if p.require_symbols {
        parts.push("a symbol".into());
    }
    parts.join(", ")
}

pub struct Refusal {
    pub step: &'static str,
    pub text: String,
    pub verdict: String,
}

fn has(pattern: &str, text: &str) -> bool {
    Regex::new(pattern).is_ok_and(|r| r.is_match(text))
}

/// Why Cognito refused a sign-in, in words, with what to do about it.
pub fn refusal_of(code: &str, message: &str, username: &str, policy: &str) -> Refusal {
    let r = |step, text: String, verdict: String| Refusal {
        step,
        text,
        verdict,
    };
    let not_authorized = code == "NotAuthorizedException";
    if code == "UserNotConfirmedException" {
        return r(
            "Confirmed",
            format!(
                "{username} hasn't confirmed their sign-up (\"{message}\"). The emulator delivers no confirmation codes: confirm them on the Users tab (AdminConfirmSignUp), or auto-confirm with a pre sign-up trigger."
            ),
            format!("{username} isn't confirmed yet."),
        );
    }
    if not_authorized && has("(?i)disabled", message) {
        return r(
            "Enabled",
            format!("{username} is disabled (\"{message}\"): enable them on the Users tab."),
            format!("{username} is disabled."),
        );
    }
    if not_authorized && has("SECRET_HASH|(?i:secret hash)", message) {
        return r(
            "Client secret",
            format!(
                "{message}. The console computes the hash from the client's secret; an app must send SECRET_HASH too."
            ),
            "The client secret's hash didn't match.".into(),
        );
    }
    if not_authorized && has("(?i)attempts exceeded", message) {
        return r(
            "Password",
            format!(
                "{message}: Cognito locks the user out for a while after repeated wrong passwords."
            ),
            "Too many wrong passwords: the user is locked out for now.".into(),
        );
    }
    if not_authorized {
        return r(
            "Password",
            format!(
                "Cognito refused the password (\"{message}\"). It says the same for a wrong username when the pool hides which users exist."
            ),
            "Wrong username or password.".into(),
        );
    }
    if code == "UserNotFoundException" {
        return r(
            "User",
            format!(
                "No user {username} in this pool (\"{message}\"). Usernames are case-sensitive unless the pool says otherwise; a pool that signs in with email takes the email address."
            ),
            format!("No user {username} in this pool."),
        );
    }
    if code == "PasswordResetRequiredException" {
        return r(
            "Password",
            format!(
                "{message}: an administrator reset the password; set a new one on the Users tab."
            ),
            "The password must be reset first.".into(),
        );
    }
    if code == "InvalidPasswordException" {
        return r(
            "New password",
            format!(
                "The new password breaks the pool's policy (\"{message}\"). The policy: {policy}."
            ),
            "The new password breaks the pool's policy.".into(),
        );
    }
    if matches!(
        code,
        "UserLambdaValidationException"
            | "UnexpectedLambdaException"
            | "InvalidLambdaResponseException"
    ) {
        let denied = has("(?i)AccessDenied", message);
        let text = if denied {
            format!(
                "A trigger couldn't be called (\"{message}\"): the function's policy must let cognito-idp.amazonaws.com call it. Use \"Allow Cognito to call it\" on the Triggers tab."
            )
        } else if has("(?i)Unrecognizable lambda output", message) {
            format!(
                "A trigger answered with something Cognito can't read (\"{message}\"): the function must return the event it was given, with its response part filled in."
            )
        } else {
            format!("A trigger refused or failed (\"{message}\"). Its log group says why.")
        };
        let verdict = if denied {
            "Cognito may not call a trigger function."
        } else {
            "A trigger refused the sign-in."
        };
        return r("Trigger", text, verdict.into());
    }
    if code == "InvalidParameterException" && has("(?i)flow not enabled", message) {
        return r(
            "Client flows",
            format!(
                "{message}: add ALLOW_USER_PASSWORD_AUTH or ALLOW_ADMIN_USER_PASSWORD_AUTH to the client's flows."
            ),
            "The client doesn't allow this flow.".into(),
        );
    }
    let shown = if code.is_empty() { "Error" } else { code };
    r(
        "Cognito",
        format!("{shown}: {message}"),
        format!("Cognito refused: {message}"),
    )
}

// ---------------------------------------------------------------- identity pools

/// IAM returns policy documents URL-encoded: decoded and pretty-printed (`prettyPolicy`).
pub fn pretty_policy(raw: &str) -> String {
    let text = decode_uri_component(raw).unwrap_or_else(|| raw.to_owned());
    match serde_json::from_str::<Value>(&text) {
        Ok(v) => serde_json::to_string_pretty(&v).unwrap_or(text),
        Err(_) => text,
    }
}

/// `decodeURIComponent`, or None where it throws.
fn decode_uri_component(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The trust policy a role needs so this identity pool can give credentials for it.
pub fn trust_template(pool_id: &str) -> String {
    let doc = serde_json::json!({
        "Version": "2012-10-17",
        "Statement": [{
            "Effect": "Allow",
            "Principal": { "Federated": "cognito-identity.amazonaws.com" },
            "Action": "sts:AssumeRoleWithWebIdentity",
            "Condition": {
                "StringEquals": { "cognito-identity.amazonaws.com:aud": pool_id },
                "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": "authenticated" },
            },
        }],
    });
    serde_json::to_string_pretty(&doc).unwrap_or_default()
}

/// The values a condition key takes in a statement, whatever the operator.
fn condition_values(s: &Value, key: &str) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(Value::Object(ops)) = s.get("Condition") {
        for kv in ops.values() {
            if let Value::Object(kv) = kv {
                for (k, v) in kv {
                    if k.to_lowercase() == key {
                        out.extend(as_list(Some(v)));
                    }
                }
            }
        }
    }
    out
}

/// What the role's trust policy lets Cognito do, against what it needs for this pool.
pub fn trust_checks(trust: &str, pool_id: &str, kind: &str, role_name: &str) -> Vec<Check> {
    let Ok(doc) = serde_json::from_str::<Value>(trust) else {
        return vec![check(
            "Trust",
            "fail",
            format!("The trust policy of {role_name} isn't JSON."),
        )];
    };
    let statements = match doc.get("Statement") {
        Some(Value::Array(a)) => a.clone(),
        _ => vec![],
    };
    let fits: Vec<&Value> = statements
        .iter()
        .filter(|s| {
            str_field(s, "Effect") == Some("Allow")
                && match s.get("Principal") {
                    Some(Value::String(p)) => p == "*",
                    Some(p @ Value::Object(_)) => as_list(p.get("Federated"))
                        .iter()
                        .any(|f| f == "cognito-identity.amazonaws.com"),
                    _ => false,
                }
                && as_list(s.get("Action"))
                    .iter()
                    .any(|a| a == "sts:AssumeRoleWithWebIdentity" || a == "sts:*" || a == "*")
        })
        .collect();
    if fits.is_empty() {
        return vec![check(
            "Trust",
            "fail",
            format!(
                "The trust policy of {role_name} doesn't let cognito-identity.amazonaws.com assume it with sts:AssumeRoleWithWebIdentity, so Cognito refuses: \"Invalid identity pool configuration. Check assigned IAM roles for this pool.\""
            ),
        )];
    }
    let mut out = vec![check(
        "Trust",
        "pass",
        format!(
            "{role_name} trusts cognito-identity.amazonaws.com with sts:AssumeRoleWithWebIdentity."
        ),
    )];
    let auds: Vec<String> = fits
        .iter()
        .flat_map(|s| condition_values(s, "cognito-identity.amazonaws.com:aud"))
        .collect();
    if auds.is_empty() {
        out.push(check("Audience", "info", "The trust policy names no identity pool (cognito-identity.amazonaws.com:aud), so any identity pool could use the role. Name this one."));
    } else if auds.iter().any(|a| a == pool_id) {
        out.push(check(
            "Audience",
            "pass",
            "The trust policy names this identity pool in cognito-identity.amazonaws.com:aud.",
        ));
    } else {
        out.push(check(
            "Audience",
            "fail",
            format!("The trust policy names {} in cognito-identity.amazonaws.com:aud, not this identity pool ({pool_id}), so Cognito refuses: \"Invalid identity pool configuration.\"", auds.join(", ")),
        ));
    }
    let amrs: Vec<String> = fits
        .iter()
        .flat_map(|s| condition_values(s, "cognito-identity.amazonaws.com:amr"))
        .collect();
    if !amrs.is_empty() && !amrs.iter().any(|a| a == kind) {
        out.push(check(
            "Sign-in type",
            "fail",
            format!(
                "The trust policy allows amr {}, but this is the {kind} role.",
                amrs.join(", ")
            ),
        ));
    }
    out
}

/// "us-east-1_AbC" from "cognito-idp.us-east-1.amazonaws.com/us-east-1_AbC".
pub fn pool_of_provider(provider: &str) -> String {
    provider.rsplit('/').next().unwrap_or(provider).to_owned()
}

/// The provider name of a user pool, for an identity pool.
pub fn provider_of(pool_id: &str) -> String {
    let region = pool_id.split('_').next().unwrap_or_default();
    format!("cognito-idp.{region}.amazonaws.com/{pool_id}")
}

/// The statement ID of the permission that lets Cognito call a trigger for this pool.
pub fn statement_id(pool_id: &str) -> String {
    static NOT_WORD: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[^A-Za-z0-9_-]").expect("re"));
    format!("cognito-{}", NOT_WORD.replace_all(pool_id, "-"))
}

/// A value of a token's claims as text, as a template string shows it.
pub fn shown(v: &Value) -> String {
    js_string(v)
}

/// A claim that holds a list of names, as `string[]`.
pub fn names_of(v: Option<&Value>) -> Vec<String> {
    match v {
        Some(Value::Array(a)) => a.iter().map(js_string).collect(),
        _ => vec![],
    }
}

/// Keys of a JSON object, as a set (for tests).
pub fn keys_of(v: &Map<String, Value>) -> BTreeSet<String> {
    v.keys().cloned().collect()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn reads_client_settings() {
        let c = ClientRecord {
            id: Some("c1".into()),
            name: Some("web".into()),
            secret: Some(String::new()),
            flows: vec!["ALLOW_ADMIN_USER_PASSWORD_AUTH".into()],
            access_validity: Some(5),
            access_unit: Some("hours".into()),
            refresh_unit: Some("weeks".into()),
            ..Default::default()
        };
        let p = client_of(&c);
        assert!(!p.has_secret);
        assert_eq!(p.sign_in.as_deref(), Some("admin"));
        assert_eq!(p.access_seconds, Some(18_000));
        assert_eq!(p.id_seconds, Some(3_600));
        assert_eq!(p.refresh_seconds, None);
    }

    #[test]
    fn knows_when_cognito_may_invoke() {
        let arn = "arn:aws:cognito-idp:us-east-1:000000000000:userpool/us-east-1_abc";
        let policy = |statement: Value| json!({ "Statement": [statement] }).to_string();
        let allow = json!({ "Effect": "Allow", "Principal": { "Service": "cognito-idp.amazonaws.com" }, "Action": "lambda:InvokeFunction" });
        assert!(cognito_may_invoke(Some(&policy(allow.clone())), arn));
        let mut scoped = allow.clone();
        scoped["Condition"] = json!({ "ArnLike": { "AWS:SourceArn": "arn:aws:cognito-idp:*:*:userpool/us-east-1_a?c" } });
        assert!(cognito_may_invoke(Some(&policy(scoped.clone())), arn));
        scoped["Condition"] =
            json!({ "ArnLike": { "AWS:SourceArn": "arn:aws:cognito-idp:*:*:userpool/other" } });
        assert!(!cognito_may_invoke(Some(&policy(scoped)), arn));
        let mut other = allow.clone();
        other["Principal"] = json!({ "Service": "s3.amazonaws.com" });
        assert!(!cognito_may_invoke(Some(&policy(other)), arn));
        assert!(cognito_may_invoke(
            Some(&policy(
                json!({ "Effect": "Allow", "Principal": "*", "Action": ["*"] })
            )),
            arn
        ));
        assert!(!cognito_may_invoke(Some("nope"), arn));
        assert!(!cognito_may_invoke(None, arn));
    }

    #[test]
    fn words_durations() {
        assert_eq!(duration_words(3_600), "1 hour");
        assert_eq!(duration_words(86_400 * 30), "30 days");
        assert_eq!(duration_words(300), "5 minutes");
        assert_eq!(duration_words(61), "61 seconds");
        assert_eq!(duration_words(86_400 * 1_500), "1,500 days");
    }

    #[test]
    fn hashes_the_secret_as_cognito_wants() {
        // node -e 'console.log(require("crypto").createHmac("sha256","s3cret").update("ann"+"c1").digest("base64"))'
        assert_eq!(
            secret_hash("s3cret", "ann", "c1"),
            "pT53ziQRNE1VNgpHDPrJd8nbEw+pJ/UR7j9fda5/bu8="
        );
    }

    #[test]
    fn decodes_tokens() {
        let token = "eyJhbGciOiJSUzI1NiIsImtpZCI6ImsxIn0.eyJzdWIiOiJ4IiwiY29nbml0bzpncm91cHMiOlsiYWRtaW4iXX0.c2ln";
        let d = decode_jwt(token).unwrap();
        assert_eq!(d.header, json!({ "alg": "RS256", "kid": "k1" }));
        assert_eq!(names_of(d.claims.get("cognito:groups")), ["admin"]);
        assert_eq!(decode_jwt("a.b"), None);
        assert_eq!(
            token_problem("a.b").as_deref(),
            Some("The token isn't a JWT")
        );
        let jwks = json!({ "keys": [{ "kid": "k2" }] });
        assert_eq!(
            signature_problem(token, Ok(&jwks), "U").as_deref(),
            Some("No key with kid k1 at U")
        );
        assert_eq!(
            signature_problem(token, Err("HTTP 404"), "U").as_deref(),
            Some("The pool's keys couldn't be read: HTTP 404")
        );
        let none = "eyJhbGciOiJub25lIn0.e30.";
        assert_eq!(
            token_problem(none).as_deref(),
            Some("The token is signed with none, not RS256")
        );
    }

    #[test]
    fn checks_trust_policies() {
        let pool = "us-east-1:abc";
        let trust = trust_template(pool);
        let checks = trust_checks(&trust, pool, "authenticated", "r");
        let results: Vec<(&str, &str)> = checks
            .iter()
            .map(|c| (c.step.as_str(), c.result.as_str()))
            .collect();
        assert_eq!(results, [("Trust", "pass"), ("Audience", "pass")]);
        let checks = trust_checks(&trust, "us-east-1:other", "unauthenticated", "r");
        let results: Vec<(&str, &str)> = checks
            .iter()
            .map(|c| (c.step.as_str(), c.result.as_str()))
            .collect();
        assert_eq!(
            results,
            [
                ("Trust", "pass"),
                ("Audience", "fail"),
                ("Sign-in type", "fail")
            ]
        );
        assert_eq!(
            trust_checks("{", pool, "authenticated", "r")[0].text,
            "The trust policy of r isn't JSON."
        );
        let lambda = r#"{"Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}"#;
        assert_eq!(
            trust_checks(lambda, pool, "authenticated", "r")[0].result,
            "fail"
        );
    }

    #[test]
    fn small_helpers() {
        assert_eq!(pretty_policy("%7B%22a%22%3A1%7D"), "{\n  \"a\": 1\n}");
        assert_eq!(pretty_policy("100%"), "100%");
        assert_eq!(statement_id("us-east-1_Ab.c"), "cognito-us-east-1_Ab-c");
        assert_eq!(
            provider_of("us-east-1_X"),
            "cognito-idp.us-east-1.amazonaws.com/us-east-1_X"
        );
        assert_eq!(
            pool_of_provider("cognito-idp.us-east-1.amazonaws.com/us-east-1_X"),
            "us-east-1_X"
        );
        assert_eq!(
            function_name_of("arn:aws:lambda:us-east-1:000000000000:function:f"),
            "f"
        );
        assert_eq!(
            trigger_pairs(
                &[
                    ("PostAuthentication".into(), "b".into()),
                    ("PreSignUp".into(), "a".into()),
                    ("KMSKeyID".into(), "k".into())
                ],
                Some("c")
            ),
            [
                ("PreSignUp".to_owned(), "a".to_owned()),
                ("PreTokenGeneration".to_owned(), "c".to_owned()),
                ("PostAuthentication".to_owned(), "b".to_owned())
            ]
        );
        let r = refusal_of(
            "NotAuthorizedException",
            "Incorrect username or password.",
            "ann",
            "p",
        );
        assert_eq!(
            (r.step, r.verdict.as_str()),
            ("Password", "Wrong username or password.")
        );
        let r = refusal_of("", "boom", "ann", "p");
        assert_eq!(r.text, "Error: boom");
    }
}
