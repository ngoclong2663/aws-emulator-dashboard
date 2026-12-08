//! The pure parts of "why this answer" (`web/src/server/apigateway/request.ts`): reading the
//! request, the JWT checks, number formatting, and the verdict.

use serde_json::{Map, Value};

use super::{
    model::{Check, CheckResult, RequestInput},
    rules::{js_space, same_issuer},
};

/// A header of the request, by name in any case: the first one.
pub fn header<'a>(b: &'a RequestInput, name: &str) -> Option<&'a str> {
    b.headers
        .iter()
        .find(|h| h.name.to_lowercase() == name.to_lowercase())
        .map(|h| h.value.as_str())
}

/// `new URLSearchParams(query).get(name)`.
fn query_value(query: &str, name: &str) -> Option<String> {
    form_urlencoded::parse(query.as_bytes())
        .find(|(k, _)| k == name)
        .map(|(_, v)| v.into_owned())
}

/// The value an identity source names ($request.header.X or $request.querystring.x), or None.
pub fn identity_value(b: &RequestInput, source: &str) -> Option<String> {
    let rest = |prefix: &str| source.strip_prefix(prefix).filter(|r| !r.is_empty());
    if let Some(h) = rest("$request.header.").or_else(|| rest("method.request.header.")) {
        return header(b, h).map(str::to_owned);
    }
    if let Some(q) = rest("$request.querystring.").or_else(|| rest("method.request.querystring.")) {
        return query_value(&b.query, q);
    }
    None
}

fn group(digits: &str) -> String {
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

/// `n.toLocaleString("en-US")`: grouped thousands, at most three decimals.
pub fn num(n: f64) -> String {
    let fixed = format!("{:.3}", n.abs());
    let (int, frac) = fixed.split_once('.').unwrap_or((&fixed, ""));
    let frac = frac.trim_end_matches('0');
    let sign = if n.is_sign_negative() && (n != 0.0 || n.to_bits() != 0) {
        "-"
    } else {
        ""
    };
    if frac.is_empty() {
        format!("{sign}{}", group(int))
    } else {
        format!("{sign}{}.{frac}", group(int))
    }
}

/// `${num(n)} ${n === 1 ? one : many}`.
pub fn plural(n: f64, one: &str) -> String {
    let word = if n == 1.0 {
        one.to_owned()
    } else {
        format!("{one}s")
    };
    format!("{} {word}", num(n))
}

/// `String(n)` for the numbers the console sends AWS.
pub fn js_string(n: f64) -> String {
    if n.fract() == 0.0 && n.abs() < 1e21 {
        format!("{}", n as i64)
    } else if n != 0.0 && n.abs() < 1e-6 {
        format!("{n:e}")
    } else {
        format!("{n}")
    }
}

/// `new Date(ms).toISOString()`; None where JavaScript throws (out of range).
pub fn iso_of_millis(ms: f64) -> Option<String> {
    if !ms.is_finite() || ms.abs() > 8.64e15 {
        return None;
    }
    let ms = ms.trunc() as i64;
    let days = ms.div_euclid(86_400_000);
    let rem = ms.rem_euclid(86_400_000);
    let (h, m, s, milli) = (
        rem / 3_600_000,
        rem % 3_600_000 / 60_000,
        rem % 60_000 / 1000,
        rem % 1000,
    );
    // Civil-from-days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(mo <= 2);
    let year = if (0..=9999).contains(&y) {
        format!("{y:04}")
    } else if y < 0 {
        format!("-{:06}", -y)
    } else {
        format!("+{y:06}")
    };
    Some(format!(
        "{year}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}.{milli:03}Z"
    ))
}

/// `Number(value)` for a JSON value.
fn js_to_number(value: Option<&Value>) -> f64 {
    match value {
        None => f64::NAN,
        Some(Value::Null) => 0.0,
        Some(Value::Bool(b)) => f64::from(u8::from(*b)),
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(s)) => string_to_number(s),
        Some(Value::Array(a)) => match a.as_slice() {
            [] => 0.0,
            [one] => match one {
                Value::Array(_) | Value::Object(_) => js_to_number(Some(one)),
                Value::Null => 0.0,
                Value::String(s) => string_to_number(s),
                Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
                Value::Bool(_) => f64::NAN,
            },
            _ => f64::NAN,
        },
        Some(Value::Object(_)) => f64::NAN,
    }
}

fn string_to_number(s: &str) -> f64 {
    let t = s.trim_matches(js_space);
    if t.is_empty() {
        return 0.0;
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(digits) = t.strip_prefix(prefix) {
            return u64::from_str_radix(digits, radix).map_or(f64::NAN, |v| v as f64);
        }
    }
    let lower = t.to_lowercase();
    if lower.contains("inf") || lower.contains("nan") || t.contains('_') {
        return match t {
            "Infinity" | "+Infinity" => f64::INFINITY,
            "-Infinity" => f64::NEG_INFINITY,
            _ => f64::NAN,
        };
    }
    t.parse::<f64>().unwrap_or(f64::NAN)
}

/// The claims an authorizer checks, as the JWT authorizer does. Err where JavaScript throws.
pub fn jwt_checks(
    claims: Option<&Map<String, Value>>,
    issuer: Option<&str>,
    audience: &[String],
    scopes: &[String],
    what: &str,
    now_ms: i64,
) -> Result<Vec<Check>, String> {
    let step = "Authorizer";
    let Some(claims) = claims else {
        return Ok(vec![Check::fail(
            step,
            format!(
                "The {what} isn't a JWT (three parts separated by dots), so API Gateway answers 401 Unauthorized."
            ),
        )]);
    };
    let mut out = Vec::new();
    let iss = claims
        .get("iss")
        .and_then(Value::as_str)
        .unwrap_or_default();
    if let Some(issuer) = issuer.filter(|i| !i.is_empty())
        && !same_issuer(issuer, iss)
    {
        let shown = if iss.is_empty() { "(none)" } else { iss };
        out.push(Check::fail(
            step,
            format!("The token's issuer {shown} isn't {issuer}: 401 Unauthorized."),
        ));
    }
    let mut aud: Vec<String> = match claims.get("aud") {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|v| v.as_str().map(str::to_owned))
            .collect(),
        Some(Value::String(s)) => vec![s.clone()],
        _ => vec![],
    };
    if let Some(Value::String(c)) = claims.get("client_id") {
        aud.push(c.clone());
    }
    if !audience.is_empty() && !aud.iter().any(|a| audience.contains(a)) {
        let shown = if aud.is_empty() {
            "none".to_owned()
        } else {
            aud.join(", ")
        };
        out.push(Check::fail(
            step,
            format!(
                "The token's audience (aud or client_id: {shown}) isn't one of {}: 401 Unauthorized.",
                audience.join(", ")
            ),
        ));
    }
    let exp = js_to_number(claims.get("exp"));
    if exp.is_finite() && exp * 1000.0 < now_ms as f64 {
        let at = iso_of_millis(exp * 1000.0).ok_or("Invalid time value")?;
        out.push(Check::fail(
            step,
            format!("The token expired at {at}: 401 Unauthorized."),
        ));
    }
    if !scopes.is_empty() {
        let has: Vec<&str> = claims
            .get("scope")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .split(' ')
            .filter(|s| !s.is_empty())
            .collect();
        if !scopes.iter().any(|s| has.contains(&s.as_str())) {
            let shown = if has.is_empty() {
                "none".to_owned()
            } else {
                has.join(", ")
            };
            out.push(Check::fail(
                step,
                format!(
                    "The route needs one of the scopes {}, and the token has {shown}: 403 Forbidden.",
                    scopes.join(", ")
                ),
            ));
        }
    }
    if out.is_empty() {
        let with = if scopes.is_empty() { "" } else { ", scopes" };
        out.push(Check::pass(
            step,
            format!(
                "The token's issuer, audience{with} and expiry are what the authorizer expects."
            ),
        ));
    }
    out.push(Check::info(
        step,
        "The emulator doesn't check a token's signature: a forged token with the right claims passes here, and would get 401 on AWS.",
    ));
    Ok(out)
}

/// The failed check that explains the status: the one naming it, else the first.
pub fn verdict_of(status: u16, checks: &[Check], fallback: &str) -> String {
    let fails: Vec<&Check> = checks
        .iter()
        .filter(|c| c.result == CheckResult::Fail)
        .collect();
    let naming = fails.iter().find(|c| {
        c.text.contains(&format!("{status} "))
            || c.text.contains(&format!("{status}:"))
            || c.text.ends_with(&format!("{status}."))
    });
    match naming.or(fails.first()) {
        Some(fail) => format!("{status}: {}", fail.text),
        None => format!("{status}: {fallback}"),
    }
}

/// Why the status is what it is when no check failed.
pub fn success_text(status: u16, integration: &str) -> &'static str {
    if status == 429 {
        return "the call was throttled: more calls came in than the limit allows (see Throttling).";
    }
    if status == 307 {
        return "the emulator sent the caller to the integration's URL instead of fetching it.";
    }
    if status >= 500 {
        return if integration == "lambda" {
            "every check passed, so the error comes from the function: it raised one, or its answer wasn't valid for API Gateway."
        } else {
            "every check passed, so the error comes from the integration."
        };
    }
    if status >= 400 {
        return if integration == "lambda" {
            "every check passed, so the function itself answered with this status."
        } else {
            "the integration answered with this status."
        };
    }
    match integration {
        "mock" => "every check passed, and API Gateway answered from the mapping template.",
        "lambda" => "every check passed, and the function answered.",
        _ => "every check passed, and the integration answered.",
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::domain::model::Header;

    fn request(headers: &[(&str, &str)], query: &str) -> RequestInput {
        RequestInput {
            id: "a".into(),
            kind: "http".into(),
            stage: "$default".into(),
            method: "GET".into(),
            path: "/".into(),
            query: query.into(),
            headers: headers
                .iter()
                .map(|(n, v)| Header {
                    name: (*n).into(),
                    value: (*v).into(),
                })
                .collect(),
            body: String::new(),
        }
    }

    #[test]
    fn formats_numbers_as_javascript() {
        assert_eq!(num(10_000.0), "10,000");
        assert_eq!(num(5_000.0), "5,000");
        assert_eq!(num(0.0), "0");
        assert_eq!(num(0.5), "0.5");
        assert_eq!(num(1234567.1234), "1,234,567.123");
        assert_eq!(num(100.0), "100");
        assert_eq!(plural(1.0, "call"), "1 call");
        assert_eq!(plural(3_000.0, "call"), "3,000 calls");
        assert_eq!(js_string(5.0), "5");
        assert_eq!(js_string(0.25), "0.25");
        assert_eq!(
            iso_of_millis(0.0).as_deref(),
            Some("1970-01-01T00:00:00.000Z")
        );
        assert_eq!(
            iso_of_millis(-1.0).as_deref(),
            Some("1969-12-31T23:59:59.999Z")
        );
        assert_eq!(iso_of_millis(1e16), None);
    }

    #[test]
    fn reads_identity_sources() {
        let b = request(
            &[("Authorization", "Bearer x"), ("authorization", "second")],
            "a=1&tok=y%20z&tok=2",
        );
        assert_eq!(
            identity_value(&b, "$request.header.authorization").as_deref(),
            Some("Bearer x")
        );
        assert_eq!(
            identity_value(&b, "method.request.header.AUTHORIZATION").as_deref(),
            Some("Bearer x")
        );
        assert_eq!(
            identity_value(&b, "$request.querystring.tok").as_deref(),
            Some("y z")
        );
        assert_eq!(identity_value(&b, "$request.querystring.none"), None);
        assert_eq!(identity_value(&b, "$context.x"), None);
    }

    #[test]
    fn checks_jwt_claims() {
        let claims = json!({ "iss": "https://127.0.0.1:9397/us-east-1_Abc", "client_id": "c1", "exp": 2_000_000_000, "scope": "read write" });
        let claims = claims.as_object().unwrap();
        let issuer = "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Abc";
        let ok = jwt_checks(
            Some(claims),
            Some(issuer),
            &["c1".into()],
            &["read".into()],
            "token",
            0,
        )
        .unwrap();
        assert_eq!(ok[0].result, CheckResult::Pass);
        assert_eq!(
            ok[0].text,
            "The token's issuer, audience, scopes and expiry are what the authorizer expects."
        );
        assert_eq!(ok.len(), 2);
        let bad = jwt_checks(
            Some(claims),
            Some("https://other/us-east-1_Zzz"),
            &["c2".into()],
            &["admin".into()],
            "token",
            3_000_000_000_000,
        )
        .unwrap();
        let texts: Vec<&str> = bad.iter().map(|c| c.text.as_str()).collect();
        assert_eq!(
            texts[0],
            "The token's issuer https://127.0.0.1:9397/us-east-1_Abc isn't https://other/us-east-1_Zzz: 401 Unauthorized."
        );
        assert_eq!(
            texts[1],
            "The token's audience (aud or client_id: c1) isn't one of c2: 401 Unauthorized."
        );
        assert_eq!(
            texts[2],
            "The token expired at 2033-05-18T03:33:20.000Z: 401 Unauthorized."
        );
        assert_eq!(
            texts[3],
            "The route needs one of the scopes admin, and the token has read, write: 403 Forbidden."
        );
        let none = jwt_checks(None, None, &[], &[], "token", 0).unwrap();
        assert_eq!(
            none[0].text,
            "The token isn't a JWT (three parts separated by dots), so API Gateway answers 401 Unauthorized."
        );
        let string_exp = json!({ "exp": "1" });
        let expired = jwt_checks(string_exp.as_object(), None, &[], &[], "token", 5_000).unwrap();
        assert_eq!(
            expired[0].text,
            "The token expired at 1970-01-01T00:00:01.000Z: 401 Unauthorized."
        );
    }

    #[test]
    fn picks_the_verdict() {
        let checks = vec![
            Check::pass("Stage", "fine"),
            Check::fail("Authorizer", "no header: 401 Unauthorized."),
            Check::fail("Throttling", "every call gets 429 Too Many Requests."),
        ];
        assert_eq!(
            verdict_of(429, &checks, "x"),
            "429: every call gets 429 Too Many Requests."
        );
        assert_eq!(
            verdict_of(401, &checks, "x"),
            "401: no header: 401 Unauthorized."
        );
        assert_eq!(
            verdict_of(500, &checks, "x"),
            "500: no header: 401 Unauthorized."
        );
        assert_eq!(verdict_of(200, &checks[..1], "fine."), "200: fine.");
        assert_eq!(
            success_text(200, "mock"),
            "every check passed, and API Gateway answered from the mapping template."
        );
        assert_eq!(
            success_text(502, "lambda"),
            "every check passed, so the error comes from the function: it raised one, or its answer wasn't valid for API Gateway."
        );
    }
}
