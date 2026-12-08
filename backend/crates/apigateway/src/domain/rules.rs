//! Pure rules for API Gateway: matching a request to a route or a resource, reading Lambda
//! permissions and resource policies, and reading a JWT's claims. The same rules as
//! `web/src/server/apigateway/rules.ts`.

use std::{collections::BTreeMap, sync::LazyLock};

use regex::Regex;
use serde_json::{Map, Value};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static FUNCTION_ARN: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"(arn:aws[a-z-]*:lambda:[a-z0-9-]+:[0-9]{12}:function:([A-Za-z0-9_-]+)(?::[A-Za-z0-9$_-]+)?)",
    )
});
static GREEDY: LazyLock<Regex> = LazyLock::new(|| re(r"^\{([^}]+)\+\}$"));
static VARIABLE: LazyLock<Regex> = LazyLock::new(|| re(r"^\{([^}]+)\}$"));
static HAS_GREEDY: LazyLock<Regex> = LazyLock::new(|| re(r"\{[^}]+\+\}"));
static POOL: LazyLock<Regex> = LazyLock::new(|| re(r"/([a-z]{2}-[a-z]+-[0-9]_[A-Za-z0-9]+)/?$"));

/// A function an integration or an authorizer calls.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FunctionRef {
    pub name: String,
    pub arn: String,
}

/// The function in a Lambda integration's URI: a function ARN, or API Gateway's invocation path
/// around one.
pub fn function_of_uri(uri: Option<&str>) -> Option<FunctionRef> {
    let caps = FUNCTION_ARN.captures(uri.filter(|u| !u.is_empty())?)?;
    Some(FunctionRef {
        arn: caps[1].to_owned(),
        name: caps[2].to_owned(),
    })
}

/// AWS's wildcards in an ARN pattern: `*` any run of characters, `?` one.
pub fn glob_match(pattern: &str, value: &str) -> bool {
    let mut out = String::from("(?s)^");
    for c in pattern.chars() {
        match c {
            '*' => out.push_str(".*"),
            '?' => out.push('.'),
            c => out.push_str(&regex::escape(&c.to_string())),
        }
    }
    out.push('$');
    Regex::new(&out).is_ok_and(|r| r.is_match(value))
}

/// A string, or the strings of a list; nothing for anything else.
fn list(value: Option<&Value>) -> Vec<String> {
    match value {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect(),
        _ => vec![],
    }
}

/// `decodeURIComponent`: None where JavaScript throws (a bad escape, or bytes that aren't UTF-8).
fn decode_uri_component(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = text.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// The statements of a policy document (JSON, or URL-encoded JSON); none when it can't be read.
fn statements_of(policy: Option<&str>) -> Vec<Map<String, Value>> {
    let Some(policy) = policy.filter(|p| !p.is_empty()) else {
        return vec![];
    };
    let doc: Value = match serde_json::from_str(policy) {
        Ok(v) => v,
        Err(_) => match decode_uri_component(policy).and_then(|p| serde_json::from_str(&p).ok()) {
            Some(v) => v,
            None => return vec![],
        },
    };
    let statements = match doc.get("Statement") {
        None => vec![],
        Some(Value::Array(items)) => items.clone(),
        Some(other) => vec![other.clone()],
    };
    statements
        .into_iter()
        .filter_map(|s| match s {
            Value::Object(m) => Some(m),
            _ => None,
        })
        .collect()
}

/// The source ARN conditions of a statement (`ArnLike`, `ArnEquals`, `StringLike`, `StringEquals`
/// on aws:SourceArn).
fn source_arns_of(s: &Map<String, Value>) -> Option<Vec<String>> {
    let tests: Vec<&Value> = match s.get("Condition")? {
        Value::Object(m) => m.values().collect(),
        Value::Array(items) => items.iter().collect(),
        _ => return None,
    };
    for t in tests {
        let Value::Object(t) = t else {
            continue;
        };
        if let Some((_, v)) = t.iter().find(|(k, _)| k.to_lowercase() == "aws:sourcearn") {
            return Some(list(Some(v)));
        }
    }
    None
}

fn sid_of(s: &Map<String, Value>) -> String {
    match s.get("Sid") {
        Some(Value::String(sid)) if !sid.is_empty() => sid.clone(),
        _ => "(no Sid)".into(),
    }
}

fn actions_of(s: &Map<String, Value>) -> Vec<String> {
    list(s.get("Action"))
        .into_iter()
        .map(|a| a.to_lowercase())
        .collect()
}

/// The statement of a function's policy that lets API Gateway call it for one of `source_arns`
/// (its Sid, or "(no Sid)"), or None when none does.
pub fn permission_for(policy: Option<&str>, source_arns: &[String]) -> Option<String> {
    for s in statements_of(policy) {
        if s.get("Effect").and_then(Value::as_str) != Some("Allow") {
            continue;
        }
        if !actions_of(&s)
            .iter()
            .any(|a| a == "lambda:invokefunction" || a == "lambda:*" || a == "*")
        {
            continue;
        }
        let services = match s.get("Principal") {
            Some(Value::String(p)) if p == "*" => vec!["*".to_owned()],
            Some(Value::Object(p)) => {
                let mut all = list(p.get("Service"));
                all.extend(list(p.get("AWS")));
                all
            }
            _ => vec![],
        };
        if !services
            .iter()
            .any(|v| v == "apigateway.amazonaws.com" || v == "*")
        {
            continue;
        }
        if let Some(patterns) = source_arns_of(&s)
            && !source_arns
                .iter()
                .any(|arn| patterns.iter().any(|p| glob_match(p, arn)))
        {
            continue;
        }
        return Some(sid_of(&s));
    }
    None
}

/// The ARN API Gateway calls a function with: `arn:aws:execute-api:<region>:<account>:<api>/<rest>`.
pub fn execute_arn(region: &str, account: &str, api_id: &str, rest: &str) -> String {
    format!("arn:aws:execute-api:{region}:{account}:{api_id}/{rest}")
}

/// An HTTP API route's part of the ARN: "GET /items/{id}" → "GET/items/{id}", "$default" →
/// "$default".
pub fn route_arn_part(key: &str) -> String {
    if key == "$default" {
        key.to_owned()
    } else {
        key.replacen(" /", "/", 1)
    }
}

/// The account in an ARN, or the emulator's.
pub fn account_of(arn: &str) -> String {
    match arn.split(':').nth(4) {
        Some(a) if !a.is_empty() => a.to_owned(),
        _ => "000000000000".into(),
    }
}

/// A method and a path template: a route key's parts, or a REST method on its resource.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Template {
    pub method: String,
    pub path: String,
}

fn segments(path: &str) -> Vec<&str> {
    if path == "/" {
        vec![]
    } else {
        path.split('/').skip(1).collect()
    }
}

/// How well a path template matches a path, or None. Higher is more specific.
fn path_score(template: &str, path: &str) -> Option<i64> {
    let t = segments(template);
    let p = segments(path);
    let mut literal = 0i64;
    for (i, seg) in t.iter().enumerate() {
        if GREEDY.is_match(seg) {
            // A greedy variable takes the rest, at least one segment.
            if p.len() <= i {
                return None;
            }
            return Some(literal * 100 + i as i64 * 10);
        }
        if i >= p.len() {
            return None;
        }
        if VARIABLE.is_match(seg) {
            continue;
        }
        if *seg != p[i] {
            return None;
        }
        literal += 1;
    }
    if t.len() != p.len() {
        return None;
    }
    Some(100_000 + literal * 100 + t.len() as i64 * 10)
}

/// The index of the best template for a request: exact paths beat variables, variables beat greedy
/// ones, a method beats ANY. The first of equals wins.
pub fn best_match(templates: &[Template], method: &str, path: &str) -> Option<usize> {
    let mut best = None;
    let mut best_score = -1i64;
    for (i, t) in templates.iter().enumerate() {
        if t.method != method && t.method != "ANY" {
            continue;
        }
        let Some(score) = path_score(&t.path, path) else {
            continue;
        };
        let total = score * 2 + i64::from(t.method == method);
        if total > best_score {
            best = Some(i);
            best_score = total;
        }
    }
    best
}

/// Splits "GET /items/{id}" into method and path; None for "$default".
pub fn split_route_key(key: &str) -> Option<Template> {
    let i = key.find(' ')?;
    if key == "$default" {
        return None;
    }
    Some(Template {
        method: key[..i].to_owned(),
        path: key[i + 1..].to_owned(),
    })
}

/// Whether a path template has a greedy variable (`{proxy+}`).
pub fn has_greedy(template: &str) -> bool {
    HAS_GREEDY.is_match(template)
}

/// The values of a path's variables under a template ({ id: "42" }, { proxy: "a/b" }).
pub fn path_parameters(template: &str, path: &str) -> BTreeMap<String, String> {
    let t: Vec<&str> = template.split('/').skip(1).collect();
    let p: Vec<&str> = path.split('/').skip(1).collect();
    let mut out = BTreeMap::new();
    for (i, seg) in t.iter().enumerate() {
        if let Some(g) = GREEDY.captures(seg) {
            out.insert(g[1].to_owned(), p.get(i..).unwrap_or_default().join("/"));
        } else if let Some(v) = VARIABLE.captures(seg)
            && let Some(value) = p.get(i)
        {
            out.insert(v[1].to_owned(), (*value).to_owned());
        }
    }
    out
}

/// JavaScript's white space.
pub fn js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

/// `Buffer.from(text, "base64")`: white space skipped, decoding stops at `=` or anything else.
fn lenient_base64(text: &str) -> Vec<u8> {
    let mut bits = 0u32;
    let mut count = 0;
    let mut out = Vec::new();
    for c in text.chars() {
        if js_space(c) {
            continue;
        }
        let v = match c {
            'A'..='Z' => c as u32 - 'A' as u32,
            'a'..='z' => c as u32 - 'a' as u32 + 26,
            '0'..='9' => c as u32 - '0' as u32 + 52,
            '+' => 62,
            '/' => 63,
            _ => break,
        };
        bits = (bits << 6) | v;
        count += 6;
        if count >= 8 {
            count -= 8;
            out.push((bits >> count) as u8);
            bits &= (1 << count) - 1;
        }
    }
    out
}

/// A JWT's claims, read without checking its signature; None when it isn't a JWT.
pub fn claims_of(token: &str) -> Option<Map<String, Value>> {
    let mut rest = token;
    if let Some(head) = rest.get(..6)
        && head.eq_ignore_ascii_case("bearer")
    {
        let after = &rest[6..];
        let trimmed = after.trim_start_matches(js_space);
        if trimmed.len() < after.len() {
            rest = trimmed;
        }
    }
    let rest = rest.trim_matches(js_space);
    let parts: Vec<&str> = rest.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    let payload = parts[1].replace('-', "+").replace('_', "/");
    let json = String::from_utf8_lossy(&lenient_base64(&payload)).into_owned();
    match serde_json::from_str::<Value>(&json).ok()? {
        Value::Object(m) => Some(m),
        _ => None,
    }
}

/// The user pool in a Cognito issuer, whether AWS's form or the emulator's
/// (`https://127.0.0.1:<port>/<pool>`).
pub fn pool_of_issuer(issuer: &str) -> Option<String> {
    POOL.captures(issuer).map(|c| c[1].to_owned())
}

/// Whether a token's issuer is the one an authorizer expects: equal, or the same Cognito user pool.
pub fn same_issuer(expected: &str, actual: &str) -> bool {
    let strip = |s: &str| s.strip_suffix('/').unwrap_or(s).to_owned();
    if strip(expected) == strip(actual) {
        return true;
    }
    match pool_of_issuer(expected) {
        Some(a) => pool_of_issuer(actual).as_deref() == Some(a.as_str()),
        None => false,
    }
}

/// JavaScript truthiness of a JSON value.
fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// A resource policy's explicit denies of execute-api:Invoke that match a call (by Sid), and
/// whether any carry conditions.
pub fn policy_denies(
    policy: Option<&str>,
    arn: &str,
    stage_method_path: &str,
) -> (Vec<String>, bool) {
    let mut denied = Vec::new();
    let mut conditional = false;
    let local = format!("/{stage_method_path}");
    for s in statements_of(policy) {
        if s.get("Effect").and_then(Value::as_str) != Some("Deny") {
            continue;
        }
        if !actions_of(&s)
            .iter()
            .any(|a| a == "execute-api:invoke" || a == "execute-api:*" || a == "*")
        {
            continue;
        }
        let hits = list(s.get("Resource")).iter().any(|r| {
            glob_match(r, arn)
                || r.strip_prefix("execute-api:")
                    .is_some_and(|rest| glob_match(rest, &local))
        });
        if !hits {
            continue;
        }
        if truthy(s.get("Condition")) {
            conditional = true;
            continue;
        }
        denied.push(sid_of(&s));
    }
    (denied, conditional)
}

/// True when an integration URL points at the emulator itself, which proxies it; anything else
/// gets a redirect.
pub fn is_emulator_url(url: &str, emulator_endpoint: &str) -> bool {
    let (Ok(u), Ok(e)) = (url::Url::parse(url), url::Url::parse(emulator_endpoint)) else {
        return false;
    };
    let host = u.host_str().unwrap_or_default();
    host == e.host_str().unwrap_or_default() || host == "127.0.0.1" || host == "localhost"
}

/// API Gateway's method settings key ("~1orders~1{id}/GET") as a path ("/orders/{id}/GET").
pub fn settings_path(key: &str) -> String {
    key.replace("~1", "/")
}

/// The default limits of an account in a Region: rate, burst.
pub const ACCOUNT_THROTTLE: (f64, i64) = (10_000.0, 5_000);

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn t(method: &str, path: &str) -> Template {
        Template {
            method: method.into(),
            path: path.into(),
        }
    }

    #[test]
    fn reads_function_uris() {
        let uri = "arn:aws:apigateway:us-east-1:lambda:path/2015-03-31/functions/arn:aws:lambda:us-east-1:000000000000:function:echo:live/invocations";
        assert_eq!(
            function_of_uri(Some(uri)),
            Some(FunctionRef {
                name: "echo".into(),
                arn: "arn:aws:lambda:us-east-1:000000000000:function:echo:live".into()
            })
        );
        assert_eq!(function_of_uri(Some("https://example.com")), None);
        assert_eq!(function_of_uri(None), None);
    }

    #[test]
    fn matches_globs() {
        assert!(glob_match(
            "arn:aws:execute-api:*:*:abc/*",
            "arn:aws:execute-api:us-east-1:0:abc/dev/GET/x"
        ));
        assert!(glob_match("a?c", "abc"));
        assert!(!glob_match("a?c", "abbc"));
        assert!(glob_match("a.(c)", "a.(c)"));
        assert!(!glob_match("a.c", "abc"));
        assert!(glob_match("*", "line\nbreak"));
    }

    #[test]
    fn reads_lambda_permissions() {
        let policy = json!({ "Statement": [
            { "Sid": "s3", "Effect": "Allow", "Principal": { "Service": "s3.amazonaws.com" }, "Action": "lambda:InvokeFunction" },
            { "Sid": "deny", "Effect": "Deny", "Principal": "*", "Action": "*" },
            { "Sid": "api", "Effect": "Allow", "Principal": { "Service": "apigateway.amazonaws.com" }, "Action": "lambda:InvokeFunction",
              "Condition": { "ArnLike": { "AWS:SourceArn": "arn:aws:execute-api:us-east-1:000000000000:abc/*" } } }
        ]})
        .to_string();
        let arn = |api: &str| {
            vec![format!(
                "arn:aws:execute-api:us-east-1:000000000000:{api}/dev/GET/x"
            )]
        };
        assert_eq!(
            permission_for(Some(&policy), &arn("abc")).as_deref(),
            Some("api")
        );
        assert_eq!(permission_for(Some(&policy), &arn("xyz")), None);
        let open =
            json!({ "Statement": { "Effect": "Allow", "Principal": "*", "Action": ["lambda:*"] } })
                .to_string();
        assert_eq!(
            permission_for(Some(&open), &arn("xyz")).as_deref(),
            Some("(no Sid)")
        );
        let encoded = "%7B%22Statement%22%3A%5B%7B%22Effect%22%3A%22Allow%22%2C%22Principal%22%3A%22*%22%2C%22Action%22%3A%22*%22%7D%5D%7D";
        assert_eq!(
            permission_for(Some(encoded), &arn("x")).as_deref(),
            Some("(no Sid)")
        );
        let empty = json!({ "Statement": [{ "Effect": "Allow", "Principal": "*", "Action": "*", "Condition": { "ArnLike": { "aws:SourceArn": [] } } }] }).to_string();
        assert_eq!(permission_for(Some(&empty), &arn("x")), None);
        assert_eq!(permission_for(Some("not json"), &arn("x")), None);
        assert_eq!(permission_for(None, &arn("x")), None);
    }

    #[test]
    fn builds_arns() {
        assert_eq!(route_arn_part("GET /items/{id}"), "GET/items/{id}");
        assert_eq!(route_arn_part("$default"), "$default");
        assert_eq!(
            execute_arn("r", "1", "a", "*"),
            "arn:aws:execute-api:r:1:a/*"
        );
        assert_eq!(
            account_of("arn:aws:lambda:us-east-1:123456789012:function:f"),
            "123456789012"
        );
        assert_eq!(account_of(""), "000000000000");
        assert_eq!(settings_path("~1orders~1{id}/GET"), "/orders/{id}/GET");
    }

    #[test]
    fn matches_routes_as_api_gateway() {
        let routes = vec![
            t("ANY", "/{proxy+}"),
            t("GET", "/items/{id}"),
            t("GET", "/items/special"),
            t("ANY", "/items/{id}"),
            t("GET", "/"),
            t("ANY", "/files/{proxy+}"),
        ];
        assert_eq!(best_match(&routes, "GET", "/items/special"), Some(2));
        assert_eq!(best_match(&routes, "GET", "/items/42"), Some(1));
        assert_eq!(best_match(&routes, "POST", "/items/42"), Some(3));
        assert_eq!(best_match(&routes, "GET", "/files/a/b/c"), Some(5));
        assert_eq!(best_match(&routes, "GET", "/"), Some(4));
        assert_eq!(best_match(&routes, "POST", "/"), None);
        assert_eq!(best_match(&routes, "DELETE", "/x/y"), Some(0));
        assert_eq!(
            best_match(&[t("GET", "/files/{proxy+}")], "GET", "/files"),
            None
        );
        assert_eq!(
            split_route_key("GET /items/{id}"),
            Some(t("GET", "/items/{id}"))
        );
        assert_eq!(split_route_key("$default"), None);
        assert!(has_greedy("/files/{proxy+}"));
        assert!(!has_greedy("/items/{id}"));
        let params = path_parameters("/files/{proxy+}", "/files/a/b");
        assert_eq!(params.get("proxy").map(String::as_str), Some("a/b"));
        let params = path_parameters("/items/{id}", "/items/42");
        assert_eq!(params.get("id").map(String::as_str), Some("42"));
    }

    #[test]
    fn reads_jwt_claims() {
        // {"iss":"https://127.0.0.1:9397/us-east-1_Abc","aud":"c1","exp":1}
        let token = "Bearer eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJodHRwczovLzEyNy4wLjAuMTo5Mzk3L3VzLWVhc3QtMV9BYmMiLCJhdWQiOiJjMSIsImV4cCI6MX0.sig";
        let claims = claims_of(token).expect("claims");
        assert_eq!(claims["aud"], json!("c1"));
        assert_eq!(claims_of("abc"), None);
        assert_eq!(claims_of("a.!!!.c"), None);
        assert_eq!(
            pool_of_issuer("https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Abc").as_deref(),
            Some("us-east-1_Abc")
        );
        assert!(same_issuer(
            "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Abc",
            "https://127.0.0.1:9397/us-east-1_Abc"
        ));
        assert!(same_issuer("https://a.example/", "https://a.example"));
        assert!(!same_issuer("https://a.example", "https://b.example"));
    }

    #[test]
    fn reads_resource_policy_denies() {
        let policy = json!({ "Statement": [
            { "Sid": "all", "Effect": "Allow", "Principal": "*", "Action": "execute-api:Invoke", "Resource": "*" },
            { "Sid": "no-orders", "Effect": "Deny", "Principal": "*", "Action": "execute-api:Invoke", "Resource": "execute-api:/dev/GET/orders" },
            { "Sid": "ip", "Effect": "Deny", "Principal": "*", "Action": "execute-api:Invoke", "Resource": "*", "Condition": { "IpAddress": {} } }
        ]})
        .to_string();
        let arn = "arn:aws:execute-api:us-east-1:000000000000:abc/dev/GET/orders";
        assert_eq!(
            policy_denies(Some(&policy), arn, "dev/GET/orders"),
            (vec!["no-orders".to_owned()], true)
        );
        let arn = "arn:aws:execute-api:us-east-1:000000000000:abc/dev/GET/other";
        assert_eq!(
            policy_denies(Some(&policy), arn, "dev/GET/other"),
            (vec![], true)
        );
    }

    #[test]
    fn knows_emulator_urls() {
        assert!(is_emulator_url(
            "https://127.0.0.1:9397/x",
            "https://127.0.0.1:9397"
        ));
        assert!(is_emulator_url(
            "http://localhost/x",
            "https://127.0.0.1:9397"
        ));
        assert!(!is_emulator_url(
            "https://httpbin.org/get",
            "https://127.0.0.1:9397"
        ));
        assert!(!is_emulator_url("not a url", "https://127.0.0.1:9397"));
    }
}
