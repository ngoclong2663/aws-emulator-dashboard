//! The checks of `web/src/features/apigateway/schemas/apigateway-schemas.ts`, with the same
//! messages, in the same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, enum_or, list, number, opt_text, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim, length},
};

use crate::domain::{
    AuthorizerInput, AuthorizerTarget, CorsInput, DeployInput, Header, HttpApiInput,
    HttpStageInput, IntegrationInput, IntegrationTarget, KeyInput, PermissionInput, PlanInput,
    QuotaInput, RequestInput, RestStageInput, RouteInput, RouteThrottle, Tags, Throttle,
};

/// JavaScript's `\s`, for a character class.
const JS_SPACE: &str = r"\t\n\x0B\x0C\r \x{a0}\x{1680}\x{2000}-\x{200a}\x{2028}\x{2029}\x{202f}\x{205f}\x{3000}\x{feff}";

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static ID: LazyLock<Regex> = LazyLock::new(|| re(r"^[a-z0-9]{1,32}$"));
static STAGE: LazyLock<Regex> = LazyLock::new(|| re(r"^(\$default|[A-Za-z0-9_-]{1,128})$"));
static FUNCTION: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_-]{1,64}$"));
static PATH: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"^/[^{JS_SPACE}?#]*$")));
static QUERY: LazyLock<Regex> = LazyLock::new(|| re(&format!(r"^[^{JS_SPACE}#]*$")));
static HEADER: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$"));
static ROUTE_KEY: LazyLock<Regex> = LazyLock::new(|| {
    re(&format!(
        r"^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ANY) (/[^{JS_SPACE}]*)$"
    ))
});
static GREEDY_END: LazyLock<Regex> = LazyLock::new(|| re(r"\+\}$"));
static GREEDY: LazyLock<Regex> = LazyLock::new(|| re(r"^\{[A-Za-z0-9_]+\+\}$"));
static PARAM: LazyLock<Regex> = LazyLock::new(|| re(r"^\{[A-Za-z0-9_]+\+?\}$"));
static IDENTITY: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^\$(request\.(header|querystring)\.[A-Za-z0-9_.-]+|context\.[A-Za-z0-9_.]+|stageVariables\.[A-Za-z0-9_]+)$",
    )
});
static VARIABLE: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_]{1,64}$"));
static LOG_GROUP: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_\-/.#]{1,512}$"));

const METHODS: &[&str] = &["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const ROUTE_METHODS: &[&str] = &[
    "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "ANY",
];
const CORS_METHODS: &[&str] = &[
    "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "ANY", "*",
];
const QUOTA_PERIODS: &[&str] = &["DAY", "WEEK", "MONTH"];
const PAYLOAD_VERSIONS: &[&str] = &["2.0", "1.0"];
const KINDS: &[&str] = &["http", "rest"];
const AUTH_TYPES: &[&str] = &["NONE", "JWT", "CUSTOM"];
const WHOLE: &str = "Enter a whole number";
const API_ID: &str = "An API ID such as a1b2c3d4e5";
const STAGE_NAME: &str = "$default, or letters, digits, - and _";
const PICK_FUNCTION: &str = "Pick a function";
const DEFAULT_IDENTITY: &str = "$request.header.Authorization";
const DEFAULT_LOG_FORMAT: &str = "$context.requestId $context.routeKey $context.status";

// ---------------------------------------------------------------- pieces

fn api_id(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(issues, m, field, true, &[Rule::Matches(&ID, API_ID)]).unwrap_or_default()
}

fn child_id(issues: &mut Issues, m: &Map<String, Value>, field: &str, what: &str) -> String {
    let message = format!("Pick {what}");
    text(issues, m, field, true, &[Rule::Matches(&ID, &message)]).unwrap_or_default()
}

fn opt_child_id(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    what: &str,
) -> Option<String> {
    let message = format!("Pick {what}");
    opt_text(issues, m, field, true, &[Rule::Matches(&ID, &message)])
}

fn opt_api_id(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    opt_text(issues, m, field, true, &[Rule::Matches(&ID, API_ID)])
}

/// `.nullable().default(null)`: None when absent or null.
fn nullable<'a>(m: &'a Map<String, Value>, field: &str) -> Option<&'a Value> {
    m.get(field).filter(|v| !v.is_null())
}

fn nullable_child_id(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    what: &str,
) -> Option<String> {
    let value = nullable(m, field)?;
    let message = format!("Pick {what}");
    text_of(
        issues,
        field,
        Some(value),
        true,
        &[Rule::Matches(&ID, &message)],
    )
}

/// `name(what, max)`.
fn name_of(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    what: &str,
    max: usize,
) -> String {
    let empty = format!("Enter a {what} name");
    let long = format!("At most {max} characters");
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Min(1, &empty), Rule::Max(max, &long)],
    )
    .unwrap_or_default()
}

fn stage_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(issues, m, field, true, &[Rule::Matches(&STAGE, STAGE_NAME)]).unwrap_or_default()
}

fn function_name(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "functionName",
        true,
        &[Rule::Matches(&FUNCTION, PICK_FUNCTION)],
    )
    .unwrap_or_default()
}

/// `z.string().trim().max(max)` with Zod's message, or `default` when absent.
fn trimmed_or(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    max: (usize, &str),
    default: &str,
) -> String {
    if m.get(field).is_none() {
        return default.to_owned();
    }
    text(issues, m, field, true, &[Rule::Max(max.0, max.1)]).unwrap_or_default()
}

fn description(issues: &mut Issues, m: &Map<String, Value>, message: &str) -> String {
    trimmed_or(issues, m, "description", (1024, message), "")
}

const DESCRIPTION_MAX: &str = "Too big: expected string to have <=1024 characters";

fn bool_or(issues: &mut Issues, m: &Map<String, Value>, field: &str, default: bool) -> bool {
    issues.opt_boolean(m, field).unwrap_or(default)
}

/// A number JavaScript sees as an integer (5.0 is 5).
fn integer(value: &Value) -> Option<i64> {
    let n = value.as_number()?;
    n.as_i64().or_else(|| {
        let f = n.as_f64()?;
        (f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0).then_some(f as i64)
    })
}

/// `z.number({ error: type_message }).int(int_message)`; None (and a fatal issue) when it isn't
/// a whole number.
fn int_of(
    issues: &mut Issues,
    field: &str,
    value: Option<&Value>,
    type_message: Option<&str>,
    int_message: Option<&str>,
) -> Option<i64> {
    match value {
        Some(v @ Value::Number(_)) => {
            let n = integer(v);
            if n.is_none() {
                let message =
                    int_message.map_or_else(|| zod::expected("int", Some(v)), str::to_owned);
                issues.fatal(field, message);
            }
            n
        }
        other => {
            let message =
                type_message.map_or_else(|| zod::expected("number", other), str::to_owned);
            issues.fatal(field, message);
            None
        }
    }
}

/// `rate` and `burst` of an object.
fn rate_burst(issues: &mut Issues, m: &Map<String, Value>) -> (Option<f64>, Option<i64>) {
    let rate = number(issues, m, "rate", Some("Enter a number"));
    if let Some(r) = rate {
        issues.check(r >= 0.0, "rate", "At least 0");
        issues.check(r <= 10_000.0, "rate", "At most 10,000");
    }
    let burst = int_of(issues, "burst", m.get("burst"), Some(WHOLE), Some(WHOLE));
    if let Some(b) = burst {
        issues.check(b >= 0, "burst", "At least 0");
        issues.check(b <= 5_000, "burst", "At most 5,000");
    }
    (rate, burst)
}

/// `throttleSchema` under `field`, when the value is there.
fn throttle_of(issues: &mut Issues, field: &str, value: Option<&Value>) -> Option<Throttle> {
    let Some(Value::Object(t)) = value else {
        issues.fatal(field, zod::expected("object", value));
        return None;
    };
    let mut inner = Issues::default();
    let (rate, burst) = rate_burst(&mut inner, t);
    issues.nest(field, inner);
    Some(Throttle {
        rate: rate.unwrap_or_default(),
        burst: burst.unwrap_or_default(),
    })
}

/// `throttleSchema.nullable().default(null)`.
fn opt_throttle(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<Throttle> {
    let value = nullable(m, field)?;
    throttle_of(issues, field, Some(value))
}

/// `z.string().trim().min(1).max(256)` as a list item, with Zod's messages.
fn short_item(issues: &mut Issues, field: &str, v: &Value) -> Option<String> {
    text_of(
        issues,
        field,
        Some(v),
        true,
        &[
            Rule::Min(1, "Too small: expected string to have >=1 characters"),
            Rule::Max(256, "Too big: expected string to have <=256 characters"),
        ],
    )
}

fn items_max(n: usize) -> String {
    format!("Too big: expected array to have <={n} items")
}

/// `routeKey`: "GET /items/{id}", "ANY /{proxy+}" or "$default", as AWS checks it.
fn is_route_key(v: &str) -> bool {
    if v == "$default" {
        return true;
    }
    let Some(c) = ROUTE_KEY.captures(v) else {
        return false;
    };
    let path = &c[2];
    if path == "/" {
        return true;
    }
    let segments: Vec<&str> = path.split('/').skip(1).collect();
    let last = segments.len().saturating_sub(1);
    segments.iter().enumerate().all(|(i, s)| {
        !s.is_empty()
            && (!GREEDY_END.is_match(s) || (i == last && GREEDY.is_match(s)))
            && (!s.contains('{') || PARAM.is_match(s))
    })
}

const ROUTE_KEY_MESSAGE: &str = "A method and a path, such as \"GET /items/{id}\", or $default";

fn route_key(issues: &mut Issues, field: &str, value: Option<&Value>) -> String {
    text_of(
        issues,
        field,
        value,
        true,
        &[Rule::Holds(is_route_key, ROUTE_KEY_MESSAGE)],
    )
    .unwrap_or_default()
}

/// `z.url({ protocol, error })`: trimmed; one message for every issue, `.max(n)` included (the
/// schema's error replaces Zod's own messages).
fn url_of(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    protocols: &[&str],
    message: &str,
    max: Option<usize>,
) -> String {
    let value = m.get(field);
    let Some(Value::String(raw)) = value else {
        issues.fatal(field, message);
        if let (Some(max), Some(Value::Array(a))) = (max, value)
            && a.len() > max
        {
            issues.add(field, message);
        }
        return String::new();
    };
    let trimmed = js_trim(raw);
    let ok = url::Url::parse(trimmed)
        .ok()
        .is_some_and(|u| protocols.contains(&u.scheme()));
    if !ok {
        issues.add(field, message);
    }
    let out = if ok { trimmed } else { raw.as_str() };
    if let Some(max) = max
        && length(out) > max
    {
        issues.add(field, message);
    }
    out.to_owned()
}

fn identity_source(issues: &mut Issues, m: &Map<String, Value>) -> Vec<String> {
    let sizes = [
        Rule::Min(1, "Give at least one identity source"),
        Rule::Max(5, "At most 5"),
    ];
    list(
        issues,
        m,
        "identitySource",
        Some(vec![DEFAULT_IDENTITY.to_owned()]),
        &sizes,
        |issues, v| {
            text_of(
                issues,
                "identitySource",
                Some(v),
                true,
                &[Rule::Matches(
                    &IDENTITY,
                    "Such as $request.header.Authorization",
                )],
            )
        },
    )
    .unwrap_or_default()
}

/// `z.discriminatedUnion("type", ...)`: the object and its type, or the refusal.
fn union_of<'a>(
    input: Option<&'a Value>,
    options: &[&str],
) -> Result<(&'a Map<String, Value>, String), AppError> {
    let m = zod::object(input)?;
    match m.get("type").and_then(Value::as_str) {
        Some(t) if options.contains(&t) => Ok((m, t.to_owned())),
        _ => {
            let all: Vec<String> = options.iter().map(|o| format!("'{o}'")).collect();
            let mut issues = Issues::default();
            issues.fatal(
                "type",
                format!("Invalid discriminator value. Expected {}", all.join(" | ")),
            );
            Err(issues.finish().unwrap_err())
        }
    }
}

/// `timeoutMs`: 50 to 30,000 ms; absent: 30,000.
fn timeout_ms(issues: &mut Issues, m: &Map<String, Value>) -> i64 {
    if m.get("timeoutMs").is_none() {
        return 30_000;
    }
    let Some(n) = int_of(issues, "timeoutMs", m.get("timeoutMs"), None, None) else {
        return 0;
    };
    issues.check(n >= 50, "timeoutMs", "At least 50 ms");
    issues.check(n <= 30_000, "timeoutMs", "At most 30,000 ms");
    n
}

// ---------------------------------------------------------------- queries

/// `apiQuerySchema`.
pub fn api_query(input: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(input))?;
    let mut issues = Issues::default();
    let id = api_id(&mut issues, m, "id");
    issues.finish()?;
    Ok(id)
}

/// `childQuerySchema(what)`: the API's ID and the child's.
pub fn child_query(input: &Value, what: &str) -> Result<(String, String), AppError> {
    let m = zod::object(Some(input))?;
    let mut issues = Issues::default();
    let api = api_id(&mut issues, m, "apiId");
    let id = child_id(&mut issues, m, "id", what);
    issues.finish()?;
    Ok((api, id))
}

/// `stageQuerySchema`.
pub fn stage_query(input: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(input))?;
    let mut issues = Issues::default();
    let api = api_id(&mut issues, m, "apiId");
    let name = stage_name(&mut issues, m, "name");
    issues.finish()?;
    Ok((api, name))
}

/// `keyQuerySchema` ("a key") and `planQuerySchema` ("a usage plan").
pub fn id_query(input: &Value, what: &str) -> Result<String, AppError> {
    let m = zod::object(Some(input))?;
    let mut issues = Issues::default();
    let id = child_id(&mut issues, m, "id", what);
    issues.finish()?;
    Ok(id)
}

// ---------------------------------------------------------------- bodies

/// `requestSchema`.
pub fn request(input: Option<&Value>) -> Result<RequestInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = api_id(&mut issues, m, "id");
    let kind = issues.one_of(m, "kind", KINDS).unwrap_or_default();
    let stage = stage_name(&mut issues, m, "stage");
    let method = issues.one_of(m, "method", METHODS).unwrap_or_default();
    let path = text(
        &mut issues,
        m,
        "path",
        true,
        &[Rule::Matches(
            &PATH,
            "A path that starts with /, without ? or #",
        )],
    )
    .unwrap_or_default();
    let query = if m.get("query").is_none() {
        String::new()
    } else {
        let q = text(
            &mut issues,
            m,
            "query",
            true,
            &[
                Rule::Max(2048, "At most 2,048 characters"),
                Rule::Matches(&QUERY, "No spaces or #"),
            ],
        )
        .unwrap_or_default();
        q.strip_prefix('?').map(str::to_owned).unwrap_or(q)
    };
    let headers = list(
        &mut issues,
        m,
        "headers",
        Some(vec![]),
        &[Rule::Max(20, "At most 20 headers")],
        |issues, v| {
            let Value::Object(h) = v else {
                issues.fatal("headers", zod::expected("object", Some(v)));
                return None;
            };
            let mut inner = Issues::default();
            let name = text(
                &mut inner,
                h,
                "name",
                true,
                &[Rule::Matches(&HEADER, "A header name")],
            );
            let value = text(
                &mut inner,
                h,
                "value",
                false,
                &[Rule::Max(8192, "At most 8,192 characters")],
            );
            issues.nest("headers", inner);
            Some(Header {
                name: name.unwrap_or_default(),
                value: value.unwrap_or_default(),
            })
        },
    )
    .unwrap_or_default();
    let body = if m.get("body").is_none() {
        String::new()
    } else {
        text(
            &mut issues,
            m,
            "body",
            false,
            &[Rule::Max(65_536, "At most 64 KB")],
        )
        .unwrap_or_default()
    };
    issues.finish()?;
    Ok(RequestInput {
        id,
        kind,
        stage,
        method,
        path,
        query,
        headers,
        body,
    })
}

fn cors_list(issues: &mut Issues, m: &Map<String, Value>, field: &str, max: usize) -> Vec<String> {
    let message = items_max(max);
    list(
        issues,
        m,
        field,
        Some(vec![]),
        &[Rule::Max(max, &message)],
        |issues, v| short_item(issues, field, v),
    )
    .unwrap_or_default()
}

/// `corsSchema` under "cors".
fn cors(issues: &mut Issues, m: &Map<String, Value>) -> Option<CorsInput> {
    let value = nullable(m, "cors")?;
    let Value::Object(c) = value else {
        issues.fatal("cors", zod::expected("object", Some(value)));
        return None;
    };
    let mut inner = Issues::default();
    let allow_origins = cors_list(&mut inner, c, "allowOrigins", 20);
    let methods_max = items_max(9);
    let allow_methods = list(
        &mut inner,
        c,
        "allowMethods",
        Some(vec![]),
        &[Rule::Max(9, &methods_max)],
        |issues, v| {
            let item = Map::from_iter([("allowMethods".to_owned(), v.clone())]);
            issues.one_of(&item, "allowMethods", CORS_METHODS)
        },
    )
    .unwrap_or_default();
    let allow_headers = cors_list(&mut inner, c, "allowHeaders", 20);
    let expose_headers = cors_list(&mut inner, c, "exposeHeaders", 20);
    let max_age = match nullable(c, "maxAge") {
        None => None,
        Some(v) => {
            let n = int_of(&mut inner, "maxAge", Some(v), None, Some(WHOLE));
            if let Some(n) = n {
                inner.check(n >= -1, "maxAge", "At least -1");
                inner.check(n <= 86_400, "maxAge", "At most 86,400");
            }
            n
        }
    };
    let allow_credentials = bool_or(&mut inner, c, "allowCredentials", false);
    issues.nest("cors", inner);
    Some(CorsInput {
        allow_origins,
        allow_methods,
        allow_headers,
        expose_headers,
        max_age,
        allow_credentials,
    })
}

/// `httpApiSchema`.
pub fn http_api(input: Option<&Value>) -> Result<HttpApiInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = opt_api_id(&mut issues, m, "id");
    let name = name_of(&mut issues, m, "name", "API", 128);
    let description = description(&mut issues, m, "At most 1,024 characters");
    let default_stage = bool_or(&mut issues, m, "defaultStage", true);
    let cors = cors(&mut issues, m);
    issues.finish()?;
    Ok(HttpApiInput {
        id,
        name,
        description,
        default_stage,
        cors,
    })
}

/// `routeSchema`, with its refinements.
pub fn route(input: Option<&Value>) -> Result<RouteInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let api_id = api_id(&mut issues, m, "apiId");
    let id = opt_child_id(&mut issues, m, "id", "a route");
    let key = route_key(&mut issues, "key", m.get("key"));
    let integration_id = nullable_child_id(&mut issues, m, "integrationId", "an integration");
    let authorization_type =
        enum_or(&mut issues, m, "authorizationType", AUTH_TYPES, "NONE").unwrap_or_default();
    let authorizer_id = nullable_child_id(&mut issues, m, "authorizerId", "an authorizer");
    let scopes = list(
        &mut issues,
        m,
        "scopes",
        Some(vec![]),
        &[Rule::Max(10, "At most 10 scopes")],
        |issues, v| short_item(issues, "scopes", v),
    )
    .unwrap_or_default();
    if !issues.aborted() {
        let no_authorizer = authorizer_id.as_deref().is_none_or(str::is_empty);
        if authorization_type != "NONE" && no_authorizer {
            issues.add("authorizerId", "Pick an authorizer");
        }
        if authorization_type != "JWT" && !scopes.is_empty() {
            issues.add("scopes", "Only a JWT authorizer checks scopes");
        }
    }
    issues.finish()?;
    Ok(RouteInput {
        api_id,
        id,
        key,
        integration_id,
        authorization_type,
        authorizer_id,
        scopes,
    })
}

/// `integrationSchema`.
pub fn integration(input: Option<&Value>) -> Result<IntegrationInput, AppError> {
    let (m, kind) = union_of(input, &["lambda", "http"])?;
    let mut issues = Issues::default();
    let api_id = api_id(&mut issues, m, "apiId");
    let id = opt_child_id(&mut issues, m, "id", "an integration");
    let target = if kind == "lambda" {
        let function_name = function_name(&mut issues, m);
        let payload_version =
            enum_or(&mut issues, m, "payloadVersion", PAYLOAD_VERSIONS, "2.0").unwrap_or_default();
        IntegrationTarget::Lambda {
            function_name,
            payload_version,
        }
    } else {
        let url = url_of(
            &mut issues,
            m,
            "url",
            &["http", "https"],
            "An http:// or https:// URL",
            Some(2048),
        );
        let method = enum_or(&mut issues, m, "method", ROUTE_METHODS, "ANY").unwrap_or_default();
        IntegrationTarget::Http { url, method }
    };
    let timeout_ms = timeout_ms(&mut issues, m);
    issues.finish()?;
    Ok(IntegrationInput {
        api_id,
        id,
        target,
        timeout_ms,
    })
}

/// `authorizerSchema`.
pub fn authorizer(input: Option<&Value>) -> Result<AuthorizerInput, AppError> {
    let (m, kind) = union_of(input, &["jwt", "lambda"])?;
    let mut issues = Issues::default();
    let api_id = api_id(&mut issues, m, "apiId");
    let id = opt_child_id(&mut issues, m, "id", "an authorizer");
    let name = name_of(&mut issues, m, "name", "authorizer", 128);
    let identity_source = identity_source(&mut issues, m);
    let target = if kind == "jwt" {
        let issuer = url_of(
            &mut issues,
            m,
            "issuer",
            &["https"],
            "An https:// issuer URL",
            None,
        );
        let audience = list(
            &mut issues,
            m,
            "audience",
            None,
            &[
                Rule::Min(1, "Give at least one audience (a client ID)"),
                Rule::Max(10, "At most 10"),
            ],
            |issues, v| short_item(issues, "audience", v),
        )
        .unwrap_or_default();
        AuthorizerTarget::Jwt { issuer, audience }
    } else {
        let function_name = function_name(&mut issues, m);
        let simple_responses = bool_or(&mut issues, m, "simpleResponses", true);
        let ttl = if m.get("ttl").is_none() {
            0
        } else {
            let n = int_of(&mut issues, "ttl", m.get("ttl"), None, Some(WHOLE));
            if let Some(n) = n {
                issues.check(n >= 0, "ttl", "At least 0");
                issues.check(n <= 3_600, "ttl", "At most 3,600");
            }
            n.unwrap_or_default()
        };
        AuthorizerTarget::Lambda {
            function_name,
            simple_responses,
            ttl,
        }
    };
    issues.finish()?;
    Ok(AuthorizerInput {
        api_id,
        id,
        name,
        identity_source,
        target,
    })
}

/// `variables`: a record of names to values; absent: none.
fn variables(issues: &mut Issues, m: &Map<String, Value>) -> Tags {
    let mut out = Tags::new();
    let Some(value) = m.get("variables") else {
        return out;
    };
    let Value::Object(vars) = value else {
        issues.fatal("variables", zod::expected("record", Some(value)));
        return out;
    };
    for (k, v) in vars {
        if !VARIABLE.is_match(k) {
            issues.fatal("variables", "Invalid key in record");
            continue;
        }
        if let Some(s) = text_of(
            issues,
            "variables",
            Some(v),
            false,
            &[Rule::Max(
                512,
                "Too big: expected string to have <=512 characters",
            )],
        ) {
            out.insert(k.clone(), s);
        }
    }
    out
}

/// `httpStageSchema`.
pub fn http_stage(input: Option<&Value>) -> Result<HttpStageInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let api_id = api_id(&mut issues, m, "apiId");
    let create = bool_or(&mut issues, m, "create", false);
    let name = stage_name(&mut issues, m, "name");
    let auto_deploy = bool_or(&mut issues, m, "autoDeploy", true);
    let throttle = opt_throttle(&mut issues, m, "throttle");
    let settings_max = items_max(50);
    let route_settings = list(
        &mut issues,
        m,
        "routeSettings",
        Some(vec![]),
        &[Rule::Max(50, &settings_max)],
        |issues, v| {
            let Value::Object(r) = v else {
                issues.fatal("routeSettings", zod::expected("object", Some(v)));
                return None;
            };
            let mut inner = Issues::default();
            let route_key = route_key(&mut inner, "routeKey", r.get("routeKey"));
            let (rate, burst) = rate_burst(&mut inner, r);
            issues.nest("routeSettings", inner);
            Some(RouteThrottle {
                route_key,
                rate: rate.unwrap_or_default(),
                burst: burst.unwrap_or_default(),
            })
        },
    )
    .unwrap_or_default();
    let access_log_group = nullable(m, "accessLogGroup").and_then(|v| {
        text_of(
            &mut issues,
            "accessLogGroup",
            Some(v),
            true,
            &[Rule::Matches(&LOG_GROUP, "A log group name")],
        )
    });
    let access_log_format = trimmed_or(
        &mut issues,
        m,
        "accessLogFormat",
        (1024, DESCRIPTION_MAX),
        DEFAULT_LOG_FORMAT,
    );
    let variables = variables(&mut issues, m);
    issues.finish()?;
    Ok(HttpStageInput {
        api_id,
        create,
        name,
        auto_deploy,
        throttle,
        route_settings,
        access_log_group,
        access_log_format,
        variables,
    })
}

/// `deploySchema`.
pub fn deploy(input: Option<&Value>) -> Result<DeployInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = api_id(&mut issues, m, "id");
    let kind = issues.one_of(m, "kind", KINDS).unwrap_or_default();
    let stage = stage_name(&mut issues, m, "stage");
    let description = description(&mut issues, m, DESCRIPTION_MAX);
    issues.finish()?;
    Ok(DeployInput {
        id,
        kind,
        stage,
        description,
    })
}

/// `permissionSchema`.
pub fn permission(input: Option<&Value>) -> Result<PermissionInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = api_id(&mut issues, m, "id");
    let function_name = function_name(&mut issues, m);
    issues.finish()?;
    Ok(PermissionInput { id, function_name })
}

/// `restStageSchema`: the throttle may be null, not absent.
pub fn rest_stage(input: Option<&Value>) -> Result<RestStageInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = api_id(&mut issues, m, "id");
    let stage = stage_name(&mut issues, m, "stage");
    let throttle = match m.get("throttle") {
        Some(Value::Null) => None,
        value => throttle_of(&mut issues, "throttle", value),
    };
    issues.finish()?;
    Ok(RestStageInput {
        id,
        stage,
        throttle,
    })
}

/// `keySchema`.
pub fn key(input: Option<&Value>) -> Result<KeyInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = opt_child_id(&mut issues, m, "id", "a key");
    let name = name_of(&mut issues, m, "name", "key", 1024);
    let description = description(&mut issues, m, DESCRIPTION_MAX);
    let enabled = bool_or(&mut issues, m, "enabled", true);
    issues.finish()?;
    Ok(KeyInput {
        id,
        name,
        description,
        enabled,
    })
}

/// `quotaSchema` under "quota".
fn quota(issues: &mut Issues, m: &Map<String, Value>) -> Option<QuotaInput> {
    let value = nullable(m, "quota")?;
    let Value::Object(q) = value else {
        issues.fatal("quota", zod::expected("object", Some(value)));
        return None;
    };
    let mut inner = Issues::default();
    let limit = int_of(&mut inner, "limit", q.get("limit"), None, Some(WHOLE));
    if let Some(n) = limit {
        inner.check(n >= 1, "limit", "At least 1");
        inner.check(
            n <= 1_000_000_000,
            "limit",
            "Too big: expected number to be <=1000000000",
        );
    }
    let period = inner.one_of(q, "period", QUOTA_PERIODS);
    issues.nest("quota", inner);
    Some(QuotaInput {
        limit: limit.unwrap_or_default(),
        period: period.unwrap_or_default(),
    })
}

/// `usagePlanSchema`.
pub fn usage_plan(input: Option<&Value>) -> Result<PlanInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = opt_child_id(&mut issues, m, "id", "a usage plan");
    let name = name_of(&mut issues, m, "name", "usage plan", 128);
    let description = description(&mut issues, m, DESCRIPTION_MAX);
    let throttle = opt_throttle(&mut issues, m, "throttle");
    let quota = quota(&mut issues, m);
    let stages_max = items_max(20);
    let stages = list(
        &mut issues,
        m,
        "stages",
        Some(vec![]),
        &[Rule::Max(20, &stages_max)],
        |issues, v| {
            let Value::Object(s) = v else {
                issues.fatal("stages", zod::expected("object", Some(v)));
                return None;
            };
            let mut inner = Issues::default();
            let api = api_id(&mut inner, s, "apiId");
            let stage = stage_name(&mut inner, s, "stage");
            issues.nest("stages", inner);
            Some((api, stage))
        },
    )
    .unwrap_or_default();
    let keys_max = items_max(100);
    let key_ids = list(
        &mut issues,
        m,
        "keyIds",
        Some(vec![]),
        &[Rule::Max(100, &keys_max)],
        |issues, v| {
            text_of(
                issues,
                "keyIds",
                Some(v),
                true,
                &[Rule::Matches(&ID, "Pick a key")],
            )
        },
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok(PlanInput {
        id,
        name,
        description,
        throttle,
        quota,
        stages,
        key_ids,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn refusal(e: AppError) -> Value {
        let mut d = *e.details.unwrap_or_default();
        d["message"] = Value::String(e.message);
        d
    }

    #[test]
    fn checks_route_keys_as_aws() {
        for ok in [
            "$default",
            "GET /",
            "ANY /{proxy+}",
            "GET /items/{id}",
            "POST /a/b",
        ] {
            assert!(is_route_key(ok), "{ok}");
        }
        for bad in [
            "GET",
            "get /",
            "GET /a//b",
            "GET /{a+}/b",
            "GET /a{b}",
            "GET /a b",
            "GET /{a-b}",
        ] {
            assert!(!is_route_key(bad), "{bad}");
        }
    }

    #[test]
    fn refuses_routes_as_zod() {
        let e = route(Some(&json!({ "apiId": "a1", "key": "GET /", "authorizationType": "CUSTOM", "scopes": ["x"] })))
            .unwrap_err();
        assert_eq!(
            refusal(e),
            json!({
                "message": "Pick an authorizer",
                "fields": { "authorizerId": ["Pick an authorizer"], "scopes": ["Only a JWT authorizer checks scopes"] },
            })
        );
        let e = route(Some(&json!({ "apiId": "a1", "key": "GET /", "scopes": ["1","2","3","4","5","6","7","8","9","10","11"] })))
            .unwrap_err();
        assert_eq!(
            refusal(e),
            json!({ "message": "At most 10 scopes", "fields": { "scopes": ["At most 10 scopes"] } })
        );
    }

    #[test]
    fn refuses_unions_and_records_as_zod() {
        let e = integration(Some(&json!({ "type": "x" }))).unwrap_err();
        assert_eq!(
            refusal(e)["message"],
            json!("Invalid discriminator value. Expected 'lambda' | 'http'")
        );
        let e = http_stage(Some(
            &json!({ "apiId": "a", "name": "b", "variables": { "a-b": 1, "c": 5 } }),
        ))
        .unwrap_err();
        assert_eq!(
            refusal(e),
            json!({
                "message": "Invalid key in record",
                "fields": { "variables": ["Invalid key in record", "Invalid input: expected string, received number"] },
            })
        );
        let e = rest_stage(Some(&json!({ "id": "a", "stage": "b" }))).unwrap_err();
        assert_eq!(
            refusal(e)["message"],
            json!("Invalid input: expected object, received undefined")
        );
    }

    #[test]
    fn reads_requests_as_zod() {
        let r = request(Some(&json!({ "id": " a1 ", "kind": "http", "stage": "$default", "method": "GET", "path": " /x ", "query": " ?a=1" })))
            .unwrap();
        assert_eq!(
            (r.id.as_str(), r.path.as_str(), r.query.as_str()),
            ("a1", "/x", "a=1")
        );
        let i = integration(Some(
            &json!({ "type": "http", "apiId": "a", "url": " http://x.com " }),
        ))
        .unwrap();
        assert!(
            matches!(i.target, IntegrationTarget::Http { ref url, ref method } if url == "http://x.com" && method == "ANY")
        );
        assert_eq!(i.timeout_ms, 30_000);
    }
}
