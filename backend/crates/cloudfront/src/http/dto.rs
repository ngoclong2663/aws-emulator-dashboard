//! The checks of `web/src/features/cloudfront/schemas/cloudfront-schemas.ts`, with the same
//! messages.

use std::sync::LazyLock;

use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim, length},
};

use crate::domain::{FunctionTestInput, GeoInput, UpdateInput};

static DISTRIBUTION_ID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^E[A-Z0-9]{1,20}$").expect("a valid pattern"));
/// A path as a viewer sends it: starts with /, no spaces.
static PATH: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^/\S*$").expect("a valid pattern"));
static FUNCTION_NAME: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_-]{1,64}$").expect("a valid pattern"));
static COUNTRY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Z]{2}$").expect("a valid pattern"));

fn distribution_id(issues: &mut Issues, m: &Map<String, Value>) -> Option<String> {
    let id = issues.string(m, "id")?;
    issues.check(DISTRIBUTION_ID.is_match(&id), "id", "Not a distribution ID");
    Some(id)
}

/// `path`: trimmed, then checked.
fn path(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    let p = js_trim(&issues.string(m, field)?).to_owned();
    issues.check(length(&p) >= 1, field, "Enter a path");
    issues.check(length(&p) <= 2048, field, "At most 2,048 characters");
    issues.check(
        PATH.is_match(&p),
        field,
        "Starts with /, without spaces, such as /index.html",
    );
    Some(p)
}

/// A list of strings checked by `check`, then its own length and uniqueness checks (which
/// don't run after a type error in an item).
fn list(
    issues: &mut Issues,
    value: Option<&Value>,
    field: &str,
    check: impl Fn(&mut Issues, &str) -> String,
) -> Option<Vec<String>> {
    match value {
        Some(Value::Array(items)) => {
            let mut found = Vec::new();
            for item in items {
                match item {
                    Value::String(s) => found.push(check(issues, s)),
                    other => issues.fatal(field, zod::expected("string", Some(other))),
                }
            }
            Some(found)
        }
        other => {
            issues.fatal(field, zod::expected("array", other));
            None
        }
    }
}

fn unique(items: &[String]) -> bool {
    items
        .iter()
        .enumerate()
        .all(|(i, x)| !items[..i].contains(x))
}

pub fn distribution_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let id = distribution_id(&mut issues, m);
    issues.finish()?;
    Ok(id.unwrap_or_default())
}

/// `{ id, path }`.
pub fn request(body: Option<&Value>) -> Result<(String, String), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = distribution_id(&mut issues, m);
    let p = path(&mut issues, m, "path");
    issues.finish()?;
    Ok((id.unwrap_or_default(), p.unwrap_or_default()))
}

/// `{ id, paths }`.
pub fn invalidation(body: Option<&Value>) -> Result<(String, Vec<String>), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = distribution_id(&mut issues, m);
    let mut own = Issues::default();
    let paths = list(&mut own, m.get("paths"), "paths", |issues, p| {
        let p = js_trim(p).to_owned();
        issues.check(length(&p) <= 1024, "paths", "At most 1,024 characters");
        issues.check(
            PATH.is_match(&p),
            "paths",
            "Starts with /, such as /index.html or /images/*",
        );
        p
    });
    if let Some(all) = &paths {
        // The array's own length counts every item, strings or not.
        let count = m.get("paths").and_then(Value::as_array).map_or(0, Vec::len);
        own.check(count >= 1, "paths", "Enter a path");
        own.check(count <= 15, "paths", "At most 15 paths");
        if !own.aborted() {
            own.check(unique(all), "paths", "Each path once");
        }
    }
    issues.nest("paths", own);
    issues.finish()?;
    Ok((id.unwrap_or_default(), paths.unwrap_or_default()))
}

pub fn function_test(body: Option<&Value>) -> Result<FunctionTestInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = issues.string(m, "name");
    if let Some(n) = &name {
        issues.check(FUNCTION_NAME.is_match(n), "name", "Not a function name");
    }
    let event = match m.get("event") {
        None => Some("viewer-request".to_owned()),
        Some(_) => issues.one_of(m, "event", &["viewer-request", "viewer-response"]),
    };
    let methods = ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"];
    let method = match m.get("method") {
        None => Some("GET".to_owned()),
        Some(_) => issues.one_of(m, "method", &methods),
    };
    let uri = path(&mut issues, m, "uri");
    issues.finish()?;
    Ok(FunctionTestInput {
        name: name.unwrap_or_default(),
        event: event.unwrap_or_default(),
        method: method.unwrap_or_default(),
        uri: uri.unwrap_or_default(),
    })
}

/// `geoSchema`: its issues, all under `geo`.
fn geo(m: &Map<String, Value>) -> (Issues, GeoInput) {
    let mut issues = Issues::default();
    let kind = issues.one_of(m, "type", &["none", "whitelist", "blacklist"]);
    let mut own = Issues::default();
    let countries = match m.get("countries") {
        None => Some(vec![]),
        value => list(&mut own, value, "countries", |issues, c| {
            issues.check(
                COUNTRY.is_match(c),
                "countries",
                "Two capital letters, such as DE",
            );
            c.to_owned()
        }),
    };
    if let (Some(all), Some(value)) = (&countries, m.get("countries")) {
        let count = value.as_array().map_or(0, Vec::len);
        own.check(count <= 250, "countries", "At most 250 countries");
        if !own.aborted() {
            own.check(unique(all), "countries", "Each country once");
        }
    }
    issues.nest("countries", own);
    let g = GeoInput {
        kind: kind.unwrap_or_default(),
        countries: countries.unwrap_or_default(),
    };
    if !issues.aborted() {
        let none = g.kind == "none";
        let message = "Choose at least one country";
        issues.check(none || !g.countries.is_empty(), "countries", message);
        let message = "No countries without a restriction";
        issues.check(!none || g.countries.is_empty(), "countries", message);
    }
    (issues, g)
}

/// Only what is sent changes.
pub fn update(body: Option<&Value>) -> Result<UpdateInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = distribution_id(&mut issues, m);
    let enabled = issues.opt_boolean(m, "enabled");
    let geo = match m.get("geo") {
        None => None,
        Some(Value::Object(g)) => {
            let (inner, found) = geo(g);
            issues.nest("geo", inner);
            Some(found)
        }
        other => {
            issues.fatal("geo", zod::expected("object", other));
            None
        }
    };
    if !issues.aborted() && enabled.is_none() && geo.is_none() {
        issues.form("Nothing to change");
    }
    issues.finish()?;
    Ok(UpdateInput {
        id: id.unwrap_or_default(),
        enabled,
        geo,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn details(e: AppError) -> Value {
        *e.details.unwrap_or_default()
    }

    #[test]
    fn refuses_as_zod() {
        let inv = |v: Value| details(invalidation(Some(&v)).expect_err("refused"));
        assert_eq!(
            inv(json!({ "id": "E1", "paths": ["/a", " /a ", "b"] })),
            json!({ "fields": { "paths": ["Starts with /, such as /index.html or /images/*", "Each path once"] } })
        );
        assert_eq!(
            inv(json!({ "id": "x", "paths": [] })),
            json!({ "fields": { "id": ["Not a distribution ID"], "paths": ["Enter a path"] } })
        );
        assert_eq!(
            inv(json!({ "id": "E1", "paths": [1, "/a", "/a"] })),
            json!({ "fields": { "paths": ["Invalid input: expected string, received number"] } })
        );
        let up = |v: Value| details(update(Some(&v)).expect_err("refused"));
        assert_eq!(
            up(json!({ "id": "E1" })),
            json!({ "fields": {}, "form": ["Nothing to change"] })
        );
        assert_eq!(
            up(json!({ "id": "E1", "geo": { "type": "whitelist" } })),
            json!({ "fields": { "geo": ["Choose at least one country"] } })
        );
        assert_eq!(
            up(json!({ "id": "E1", "geo": { "type": "none", "countries": ["DE", "DE"] } })),
            json!({ "fields": { "geo": ["Each country once", "No countries without a restriction"] } })
        );
        assert!(update(Some(&json!({ "id": "E1", "geo": { "type": "none" } }))).is_ok());
        let ft = function_test(Some(&json!({ "name": "fn", "uri": " /a " }))).expect("accepted");
        assert_eq!(
            (ft.uri.as_str(), ft.event.as_str(), ft.method.as_str()),
            ("/a", "viewer-request", "GET")
        );
        assert_eq!(
            details(request(Some(&json!({ "id": "E1", "path": "x y" }))).expect_err("refused")),
            json!({ "fields": { "path": ["Starts with /, without spaces, such as /index.html"] } })
        );
    }
}
