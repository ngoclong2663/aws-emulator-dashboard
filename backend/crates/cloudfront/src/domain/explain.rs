//! Why a request through a distribution answered as it did; the same as
//! `web/src/server/cloudfront/request.ts`.

use regex::Regex;

use shared::aws::iso_from_millis as shared_iso;

use super::{Access, Behavior, Origin, OriginGroup, Reply};

/// CloudFront path patterns: * is any run of characters (slashes too), ? one character,
/// case-sensitive.
pub fn pattern_matches(pattern: &str, path: &str) -> bool {
    let p = if pattern.starts_with('/') {
        pattern.to_owned()
    } else {
        format!("/{pattern}")
    };
    let mut source = String::from("^");
    for c in p.chars() {
        match c {
            '*' => source.push_str(".*"),
            '?' => source.push('.'),
            other => source.push_str(&regex::escape(&other.to_string())),
        }
    }
    source.push('$');
    Regex::new(&source).is_ok_and(|re| re.is_match(path))
}

/// The first behaviour whose pattern matches, else the default (the last one).
pub fn behavior_for<'a>(behaviors: &'a [Behavior], path: &str) -> Option<&'a Behavior> {
    behaviors
        .iter()
        .find(|b| b.path.as_deref().is_none_or(|p| pattern_matches(p, path)))
}

pub struct ExplainInput<'a> {
    pub path: &'a str,
    /// The query's pairs, as `URLSearchParams` reads them.
    pub query: &'a [(String, String)],
    pub reply: &'a Reply,
    pub enabled: bool,
    pub geo_type: &'a str,
    pub geo_countries: &'a [String],
    pub behavior: Option<&'a Behavior>,
    pub origin: Option<&'a Origin>,
    pub group: Option<&'a OriginGroup>,
    /// (status code, custom error page).
    pub error_pages: &'a [(i32, Option<String>)],
    /// Milliseconds since the Unix epoch.
    pub now: f64,
}

/// "a", "a and b", "a, b and c".
fn list(items: &[String]) -> String {
    match items {
        [] => String::new(),
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
    }
}

/// `Number(text)`: white space around a decimal number; empty is 0.
fn js_number(text: &str) -> f64 {
    let t = shared::zod::js_trim(text);
    if t.is_empty() {
        return 0.0;
    }
    let t = t.strip_prefix('+').unwrap_or(t);
    match t {
        "Infinity" => f64::INFINITY,
        "-Infinity" => f64::NEG_INFINITY,
        _ if t.contains(['i', 'n', 'N', 'I']) => f64::NAN,
        _ => t.parse::<f64>().unwrap_or(f64::NAN),
    }
}

fn custom_page(x: &ExplainInput, code: i32) -> Option<String> {
    let page = x.error_pages.iter().find(|(c, _)| *c == code)?;
    page.1.as_ref().map(|p| {
        format!("AWS would answer with the custom error page {p}; the emulator doesn't use custom error responses.")
    })
}

/// The object's key in the bucket: the origin path and the request path, without the first "/".
fn key_of(origin: &Origin, path: &str) -> String {
    let joined = format!("{}{path}", origin.path);
    joined.strip_prefix('/').unwrap_or(&joined).to_owned()
}

/// Why the reply is what it is, from its status, headers and body and the distribution's
/// configuration.
pub fn explain(x: &ExplainInput) -> Vec<String> {
    let reply = x.reply;
    let header = |name: &str| reply.headers.get(name).map(String::as_str);
    let cache = header("x-cache")
        .unwrap_or_default()
        .split(' ')
        .next()
        .unwrap_or_default();
    let body = reply.body.as_str();
    let mut out = Vec::new();
    if let Some(b) = x.behavior {
        let where_ = match b.path.as_deref().filter(|p| !p.is_empty()) {
            Some(p) => format!("The path matched the behaviour {p}"),
            None => "No path pattern matched, so the default behaviour (*) applied".to_owned(),
        };
        let target = match x.group {
            Some(g) => format!("the origin group {}", g.id),
            None => format!("the origin {}", b.origin),
        };
        out.push(format!("{where_}: its target is {target}."));
    }

    if cache == "FunctionGeneratedResponse" {
        let name = x
            .behavior
            .and_then(|b| b.functions.iter().find(|f| f.event == "viewer-request"))
            .map(|f| f.name.as_str())
            .unwrap_or_default();
        let text = format!(
            "The CloudFront Function {name} made this response itself at viewer request, so neither the cache nor the origin was asked."
        );
        out.push(text.replacen("  ", " ", 1));
        return out;
    }
    if body.contains("configured to block access from your country") {
        let countries = list(x.geo_countries);
        out.push(if x.geo_type == "whitelist" {
            format!("Geographic restriction: only viewers in {countries} are allowed, and the emulator treats every viewer as being in the US.")
        } else {
            format!("Geographic restriction: viewers in {countries} are blocked, and the emulator treats every viewer as being in the US.")
        });
        return out;
    }
    if !x.enabled && reply.status == 403 {
        out.push("The distribution is disabled: CloudFront refuses every request until it is enabled again.".to_owned());
        return out;
    }
    let key_groups = || {
        list(
            x.behavior
                .map(|b| b.key_groups.as_slice())
                .unwrap_or_default(),
        )
    };
    if body.contains("<Code>MissingKey</Code>") {
        out.push(format!("This behaviour only serves signed URLs or signed cookies (key group {}), and the request had neither.", key_groups()));
        return out;
    }
    let has = |name: &str| x.query.iter().any(|(k, _)| k == name);
    let signed = has("Signature") || has("Key-Pair-Id");
    let denied = body.contains("<Code>AccessDenied</Code>");
    let from_s3 = header("x-amz-request-id").is_some_and(|v| !v.is_empty());
    if reply.status == 403 && signed && denied && !from_s3 {
        let expires = x
            .query
            .iter()
            .find(|(k, _)| k == "Expires")
            .map_or(f64::NAN, |(_, v)| js_number(v));
        if expires.is_finite() && expires * 1000.0 < x.now {
            let at = shared_iso((expires * 1000.0).trunc() as i64);
            out.push(format!(
                "The signed URL expired at {at}, so CloudFront refuses it."
            ));
        } else {
            out.push(format!("The signature doesn't match: the URL was changed after signing, or signed with a key that isn't in key group {}.", key_groups()));
        }
        return out;
    }
    if reply.status == 502 {
        out.push(match x.group {
            Some(g) => {
                let codes: Vec<String> = g.status_codes.iter().map(i32::to_string).collect();
                format!(
                    "The target is an origin group. AWS would try {} in turn when the first answers {}; the emulator answers 502 for every origin group.",
                    list(&g.members),
                    codes.join(" or ")
                )
            }
            None => "CloudFront couldn't connect to the origin.".to_owned(),
        });
        return out;
    }
    if let Some(origin) = x
        .origin
        .filter(|o| reply.status == 403 && denied && o.kind == "s3")
    {
        let bucket = origin.bucket.as_deref().unwrap_or("null");
        out.push(match (origin.access, &origin.oac) {
            (Some(Access::Refused), Some(oac)) => {
                let name = if oac.name.is_empty() { &oac.id } else { &oac.name };
                format!("The bucket {bucket} refused: its policy doesn't let this distribution read through the origin access control {name}. The origin shows the statement to add.")
            }
            (Some(Access::Refused), None) => format!("The origin has no origin access control, so CloudFront asks the bucket {bucket} as an anonymous viewer, and the bucket refuses."),
            (Some(Access::Missing), _) => format!("The bucket {bucket} doesn't exist."),
            _ => format!(
                "The bucket lets this distribution read, so the object {} doesn't exist: S3 answers 403, not 404, to a reader that may not list the bucket.",
                key_of(origin, x.path)
            ),
        });
        out.extend(custom_page(x, 403));
        return out;
    }
    if reply.status >= 400 {
        out.push(format!("The origin answered {}.", reply.status));
        out.extend(custom_page(x, i32::from(reply.status)));
        return out;
    }
    if cache == "Hit" {
        out.push("Hit: CloudFront answered from its cache without asking the origin. A changed object stays cached until it expires or is invalidated.".to_owned());
    } else if cache == "Miss" {
        let from = match x.origin {
            Some(o) if o.bucket.as_deref().is_some_and(|b| !b.is_empty()) => format!(
                "the bucket {} (key {})",
                o.bucket.as_deref().unwrap_or_default(),
                key_of(o, x.path)
            ),
            o => format!(
                "the origin {}",
                o.map(|o| o.domain.as_str()).unwrap_or_default()
            ),
        };
        let policy = x
            .behavior
            .map(|b| b.cache_policy.as_str())
            .unwrap_or_default();
        out.push(format!("Miss: CloudFront fetched it from {from} and keeps it for the next viewer (cache policy {policy})."));
    }
    out
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;
    use crate::domain::{AccessControl, FunctionUse};

    fn behavior(path: Option<&str>, origin: &str) -> Behavior {
        Behavior {
            path: path.map(str::to_owned),
            origin: origin.into(),
            viewer_protocol: "redirect-to-https".into(),
            cache_policy: "CachingOptimized".into(),
            methods: vec![],
            functions: vec![],
            lambdas: vec![],
            key_groups: vec![],
        }
    }

    fn origin(access: Access, oac: bool) -> Origin {
        Origin {
            id: "main".into(),
            domain: "b.s3.us-east-1.amazonaws.com".into(),
            kind: "s3",
            bucket: Some("b".into()),
            path: String::new(),
            oac: oac.then(|| AccessControl {
                id: "E1".into(),
                name: "oac".into(),
            }),
            oai: None,
            access: Some(access),
            statement: None,
        }
    }

    fn reply(status: u16, cache: &str, body: &str) -> Reply {
        let mut headers = BTreeMap::new();
        headers.insert("x-cache".to_owned(), cache.to_owned());
        Reply {
            status,
            status_text: String::new(),
            headers,
            body: body.into(),
            bytes: body.len(),
        }
    }

    fn run(r: &Reply, b: &Behavior, o: Option<&Origin>, query: &[(String, String)]) -> Vec<String> {
        explain(&ExplainInput {
            path: "/a.txt",
            query,
            reply: r,
            enabled: true,
            geo_type: "none",
            geo_countries: &[],
            behavior: Some(b),
            origin: o,
            group: None,
            error_pages: &[(403, Some("/403.html".into()))],
            now: 2_000_000_000_000.0,
        })
    }

    #[test]
    fn matches_path_patterns() {
        assert!(pattern_matches("/img/*", "/img/a/b.png"));
        assert!(pattern_matches("img/*.png", "/img/x.png"));
        assert!(pattern_matches("/a?c", "/abc"));
        assert!(!pattern_matches("/a?c", "/ac"));
        assert!(!pattern_matches("/IMG/*", "/img/a"));
        assert!(pattern_matches("/a.b", "/a.b") && !pattern_matches("/a.b", "/axb"));
        let all = [behavior(Some("/img/*"), "img"), behavior(None, "main")];
        assert_eq!(
            behavior_for(&all, "/img/x").map(|b| b.origin.as_str()),
            Some("img")
        );
        assert_eq!(
            behavior_for(&all, "/x").map(|b| b.origin.as_str()),
            Some("main")
        );
    }

    #[test]
    fn explains_replies() {
        let b = behavior(None, "main");
        let hit = run(
            &reply(200, "Hit from cloudfront", "x"),
            &b,
            Some(&origin(Access::Allowed, true)),
            &[],
        );
        assert_eq!(
            hit,
            [
                "No path pattern matched, so the default behaviour (*) applied: its target is the origin main.",
                "Hit: CloudFront answered from its cache without asking the origin. A changed object stays cached until it expires or is invalidated.",
            ]
        );
        let miss = run(
            &reply(200, "Miss from cloudfront", "x"),
            &b,
            Some(&origin(Access::Allowed, true)),
            &[],
        );
        assert_eq!(
            miss[1],
            "Miss: CloudFront fetched it from the bucket b (key a.txt) and keeps it for the next viewer (cache policy CachingOptimized)."
        );
        let denied = "<Error><Code>AccessDenied</Code></Error>";
        let refused = run(
            &reply(403, "Error from cloudfront", denied),
            &b,
            Some(&origin(Access::Refused, true)),
            &[],
        );
        assert_eq!(refused[1..], [
            "The bucket b refused: its policy doesn't let this distribution read through the origin access control oac. The origin shows the statement to add.".to_owned(),
            "AWS would answer with the custom error page /403.html; the emulator doesn't use custom error responses.".to_owned(),
        ]);
        let anonymous = run(
            &reply(403, "Error from cloudfront", denied),
            &b,
            Some(&origin(Access::Refused, false)),
            &[],
        );
        assert!(anonymous[1].starts_with("The origin has no origin access control"));
        let gone = run(
            &reply(403, "Error from cloudfront", denied),
            &b,
            Some(&origin(Access::Allowed, true)),
            &[],
        );
        assert!(gone[1].starts_with(
            "The bucket lets this distribution read, so the object a.txt doesn't exist"
        ));
        let signed = |expires: &str| {
            vec![
                ("Expires".to_owned(), expires.to_owned()),
                ("Signature".to_owned(), "x".to_owned()),
            ]
        };
        let expired = run(
            &reply(403, "Error from cloudfront", denied),
            &b,
            None,
            &signed("1"),
        );
        assert_eq!(
            expired[1],
            "The signed URL expired at 1970-01-01T00:00:01.000Z, so CloudFront refuses it."
        );
        let mut kb = behavior(Some("/private/*"), "main");
        kb.key_groups = vec!["kg".into()];
        let tampered = run(
            &reply(403, "Error from cloudfront", denied),
            &kb,
            None,
            &signed("4000000000"),
        );
        assert_eq!(
            tampered[1],
            "The signature doesn't match: the URL was changed after signing, or signed with a key that isn't in key group kg."
        );
        let missing = run(
            &reply(403, "Error from cloudfront", "<Code>MissingKey</Code>"),
            &kb,
            None,
            &[],
        );
        assert_eq!(
            missing[1],
            "This behaviour only serves signed URLs or signed cookies (key group kg), and the request had neither."
        );
        let mut fb = behavior(None, "main");
        fb.functions = vec![FunctionUse {
            event: "viewer-request".into(),
            arn: "a/fn".into(),
            name: "fn".into(),
        }];
        let made = run(
            &reply(301, "FunctionGeneratedResponse from cloudfront", ""),
            &fb,
            None,
            &[],
        );
        assert_eq!(
            made[1],
            "The CloudFront Function fn made this response itself at viewer request, so neither the cache nor the origin was asked."
        );
        let group = OriginGroup {
            id: "grp".into(),
            members: vec!["img".into(), "spare".into()],
            status_codes: vec![403, 404],
        };
        let r = reply(502, "Error from cloudfront", "");
        let failed = explain(&ExplainInput {
            path: "/both/x",
            query: &[],
            reply: &r,
            enabled: true,
            geo_type: "none",
            geo_countries: &[],
            behavior: Some(&behavior(Some("/both/*"), "grp")),
            origin: None,
            group: Some(&group),
            error_pages: &[],
            now: 0.0,
        });
        assert_eq!(
            failed,
            [
                "The path matched the behaviour /both/*: its target is the origin group grp.",
                "The target is an origin group. AWS would try img and spare in turn when the first answers 403 or 404; the emulator answers 502 for every origin group.",
            ]
        );
        let countries = ["DE".to_owned(), "FR".to_owned(), "GB".to_owned()];
        let r = reply(
            403,
            "Error from cloudfront",
            "The Amazon CloudFront distribution is configured to block access from your country.",
        );
        let geo = explain(&ExplainInput {
            path: "/",
            query: &[],
            reply: &r,
            enabled: true,
            geo_type: "whitelist",
            geo_countries: &countries,
            behavior: None,
            origin: None,
            group: None,
            error_pages: &[],
            now: 0.0,
        });
        assert_eq!(
            geo,
            [
                "Geographic restriction: only viewers in DE, FR and GB are allowed, and the emulator treats every viewer as being in the US."
            ]
        );
    }
}
