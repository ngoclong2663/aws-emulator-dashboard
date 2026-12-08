//! The checks of `web/src/features/cognito/schemas/cognito-schemas.ts`, with Zod's messages, in
//! the same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, list, opt_text, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues, js_trim},
};

use crate::domain::{
    ClientInput, CredentialsInput, GroupInput, IdentityPoolInput, ResourceServerInput, ScopeInput,
    SignInInput, TriggerInput, UserAction, UserActionInput, UserInput, UserPoolInput,
    rules::TRIGGER_NAMES,
};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

/// JavaScript's `\s`.
const JS_SPACE: &str = r"\t\n\x0B\x0C\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}";

static POOL_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_-]+_[0-9a-zA-Z]+$"));
static CLIENT_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_+]{1,128}$"));
static IDENTITY_POOL_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_-]+:[0-9a-f-]+$"));
static ROLE_ARN: LazyLock<Regex> =
    LazyLock::new(|| re(r"^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9_+=,.@/-]{1,512}$"));
static FUNCTION_ARN: LazyLock<Regex> = LazyLock::new(|| {
    re(r"^arn:aws:lambda:[a-z0-9-]+:[0-9]{12}:function:[A-Za-z0-9_-]{1,64}(:[A-Za-z0-9_$-]+)?$")
});
static GROUP_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[\p{L}\p{M}\p{S}\p{N}\p{P}]{1,128}$"));
static ID_TOKEN: LazyLock<Regex> =
    LazyLock::new(|| re(r"^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$"));
static POOL_NAME: LazyLock<Regex> =
    LazyLock::new(|| re(&format!(r"^[A-Za-z0-9_{JS_SPACE}+=,.@-]{{1,128}}$")));
static SERVER_NAME: LazyLock<Regex> =
    LazyLock::new(|| re(&format!(r"^[A-Za-z0-9_{JS_SPACE}+=,.@-]{{1,256}}$")));
static IDENTITY_POOL_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_ ]{1,128}$"));
static EMAIL: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$",
    )
});
static DOMAIN: LazyLock<Regex> = LazyLock::new(|| re(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$"));
static IDENTIFIER: LazyLock<Regex> = LazyLock::new(|| re(r"^[\x21\x23-\x5B\x5D-\x7E]{1,256}$"));
static SCOPE_NAME: LazyLock<Regex> =
    LazyLock::new(|| re(r"^[\x21\x23-\x2E\x30-\x5B\x5D-\x7E]{1,256}$"));
static FUNCTION_NAME: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9_-]{1,64}$"));

const AUTH_FLOWS: &[&str] = &[
    "ALLOW_USER_PASSWORD_AUTH",
    "ALLOW_ADMIN_USER_PASSWORD_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
    "ALLOW_USER_SRP_AUTH",
];
const OAUTH_FLOWS: &[&str] = &["client_credentials", "code", "implicit"];
const USERNAME_ATTRIBUTES: &[&str] = &["email", "phone_number"];
const NAME_RULE: &str = "Letters, digits, spaces and + = , . @ - _, at most 128";

fn pool_id(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Matches(
            &POOL_ID,
            "A user pool ID, like us-east-1_AbC123",
        )],
    )
    .unwrap_or_default()
}

fn client_rules() -> [Rule<'static>; 1] {
    [Rule::Matches(&CLIENT_ID, "An app client ID")]
}

fn client_id(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(issues, m, field, true, &client_rules()).unwrap_or_default()
}

fn identity_pool_id(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Matches(
            &IDENTITY_POOL_ID,
            "An identity pool ID, like us-east-1:1234…",
        )],
    )
    .unwrap_or_default()
}

fn username(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "username",
        true,
        &[
            Rule::Min(1, "Enter a username"),
            Rule::Max(128, "At most 128 characters"),
        ],
    )
    .unwrap_or_default()
}

fn password(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "password",
        false,
        &[
            Rule::Min(1, "Enter a password"),
            Rule::Max(256, "At most 256 characters"),
        ],
    )
    .unwrap_or_default()
}

fn group_name(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> String {
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Matches(
            &GROUP_NAME,
            "At most 128 characters, no spaces",
        )],
    )
    .unwrap_or_default()
}

fn boolean(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> bool {
    issues.boolean(m, field).unwrap_or_default()
}

/// `whole(min, max)`: a number ("Enter a number"), whole ("A whole number"), in range.
fn whole(issues: &mut Issues, m: &Map<String, Value>, field: &str, min: i64, max: i64) -> i64 {
    let n = number_int(issues, m.get(field), field, "Enter a number");
    if let Some(n) = n {
        issues.check(n >= min, field, &format!("At least {min}"));
        issues.check(
            n <= max,
            field,
            &format!("At most {}", crate::domain::rules::grouped(max)),
        );
    }
    n.unwrap_or_default()
}

/// `z.number({ error }).int("A whole number")`.
fn number_int(issues: &mut Issues, value: Option<&Value>, field: &str, error: &str) -> Option<i64> {
    let Some(Value::Number(n)) = value else {
        issues.fatal(field, error);
        return None;
    };
    let whole = n.as_i64().or_else(|| {
        let f = n.as_f64()?;
        (f.fract() == 0.0).then_some(f as i64)
    });
    if whole.is_none() {
        issues.fatal(field, "A whole number");
    }
    whole
}

/// `roleArn.nullable()`.
fn role_or_null(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    if matches!(m.get(field), Some(Value::Null)) {
        return None;
    }
    text(
        issues,
        m,
        field,
        true,
        &[Rule::Matches(&ROLE_ARN, "Pick a role")],
    )
}

/// A string where a list with `.max(max)` goes: the type error, and Zod's size check on the
/// string's characters. True when it handled the value.
fn string_for_list(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    max: Option<usize>,
) -> bool {
    let Some(Value::String(s)) = m.get(field) else {
        return false;
    };
    issues.fatal(field, zod::expected("array", m.get(field)));
    if let Some(max) = max
        && shared::zod::length(s) > max
    {
        issues.add(
            field,
            format!("Too big: expected string to have <={max} characters"),
        );
    }
    true
}

/// `z.array(z.enum(options))` with an optional maximum (Zod's message).
fn enum_list(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    options: &[&str],
    max: Option<usize>,
) -> Vec<String> {
    if string_for_list(issues, m, field, max) {
        return vec![];
    }
    let message = max.map(|n| format!("Too big: expected array to have <={n} items"));
    let sizes: Vec<Rule> = match (&message, max) {
        (Some(msg), Some(n)) => vec![Rule::Max(n, msg.as_str())],
        _ => vec![],
    };
    let all: Vec<String> = options.iter().map(|o| format!("\"{o}\"")).collect();
    let invalid = format!("Invalid option: expected one of {}", all.join("|"));
    list(issues, m, field, None, &sizes, |issues, v| {
        match v.as_str() {
            Some(s) if options.contains(&s) => Some(s.to_owned()),
            _ => {
                issues.fatal(field, invalid.clone());
                None
            }
        }
    })
    .unwrap_or_default()
}

pub fn pool_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let id = pool_id(&mut issues, m, "id");
    issues.finish()?;
    Ok(id)
}

pub fn users_query(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let filter = if m.get("filter").is_none() {
        String::new()
    } else {
        text(
            &mut issues,
            m,
            "filter",
            true,
            &[Rule::Max(256, "At most 256 characters")],
        )
        .unwrap_or_default()
    };
    issues.finish()?;
    Ok((pool, filter))
}

pub fn identity_pool_query(q: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let id = identity_pool_id(&mut issues, m, "id");
    issues.finish()?;
    Ok(id)
}

pub fn sign_in(input: Option<&Value>) -> Result<SignInInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let client = client_id(&mut issues, m, "clientId");
    let user = username(&mut issues, m);
    let pass = password(&mut issues, m);
    let new_password = opt_text(
        &mut issues,
        m,
        "newPassword",
        false,
        &[
            Rule::Min(1, "Enter a new password"),
            Rule::Max(256, "At most 256 characters"),
        ],
    );
    issues.finish()?;
    Ok(SignInInput {
        pool_id: pool,
        client_id: client,
        username: user,
        password: pass,
        new_password,
    })
}

pub fn credentials(input: Option<&Value>) -> Result<CredentialsInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = identity_pool_id(&mut issues, m, "identityPoolId");
    let token = text(
        &mut issues,
        m,
        "idToken",
        true,
        &[
            Rule::Max(16_384, "At most 16,384 characters"),
            Rule::Matches(
                &ID_TOKEN,
                "An ID token: three base64url parts separated by dots",
            ),
        ],
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok(CredentialsInput {
        identity_pool_id: pool,
        id_token: token,
    })
}

pub fn user_pool(input: Option<&Value>) -> Result<UserPoolInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = if m.contains_key("id") {
        Some(pool_id(&mut issues, m, "id"))
    } else {
        None
    };
    let name = text(
        &mut issues,
        m,
        "name",
        true,
        &[Rule::Matches(&POOL_NAME, NAME_RULE)],
    )
    .unwrap_or_default();
    let username_attributes = enum_list(
        &mut issues,
        m,
        "usernameAttributes",
        USERNAME_ATTRIBUTES,
        Some(2),
    );
    let min_length = whole(&mut issues, m, "minLength", 6, 99);
    let require_uppercase = boolean(&mut issues, m, "requireUppercase");
    let require_lowercase = boolean(&mut issues, m, "requireLowercase");
    let require_numbers = boolean(&mut issues, m, "requireNumbers");
    let require_symbols = boolean(&mut issues, m, "requireSymbols");
    let temporary_days = whole(&mut issues, m, "temporaryDays", 0, 365);
    let admin_create_only = boolean(&mut issues, m, "adminCreateOnly");
    let deletion_protection = boolean(&mut issues, m, "deletionProtection");
    let max = TRIGGER_NAMES.len();
    let too_many = format!("Too big: expected array to have <={max} items");
    let mut trigger_issues = Issues::default();
    let triggers = if string_for_list(&mut trigger_issues, m, "triggers", Some(max)) {
        None
    } else {
        list(
            &mut trigger_issues,
            m,
            "triggers",
            None,
            &[Rule::Max(max, &too_many)],
            |issues, v| {
                let Value::Object(t) = v else {
                    issues.fatal("triggers", zod::expected("object", Some(v)));
                    return None;
                };
                let mut inner = Issues::default();
                let name = inner.one_of(t, "name", TRIGGER_NAMES);
                let arn = text(
                    &mut inner,
                    t,
                    "functionArn",
                    true,
                    &[Rule::Matches(&FUNCTION_ARN, "Pick a function")],
                );
                issues.nest("triggers", inner);
                Some(TriggerInput {
                    name: name.unwrap_or_default(),
                    function_arn: arn.unwrap_or_default(),
                })
            },
        )
    };
    // The refinement runs on a list whose items are all of the right shape.
    if let Some(found) = &triggers
        && !trigger_issues.aborted()
    {
        let mut names: Vec<&str> = found.iter().map(|t| t.name.as_str()).collect();
        names.sort_unstable();
        names.dedup();
        trigger_issues.check(
            names.len() == found.len(),
            "triggers",
            "One function per trigger",
        );
    }
    issues.nest("triggers", trigger_issues);
    issues.finish()?;
    Ok(UserPoolInput {
        id,
        name,
        username_attributes,
        min_length,
        require_uppercase,
        require_lowercase,
        require_numbers,
        require_symbols,
        temporary_days,
        admin_create_only,
        deletion_protection,
        triggers: triggers.unwrap_or_default(),
    })
}

/// `z.url()`: what the WHATWG URL parser takes, trimmed (tabs and newlines dropped).
fn url_list(issues: &mut Issues, m: &Map<String, Value>) -> Vec<String> {
    if string_for_list(issues, m, "callbackUrls", Some(100)) {
        return vec![];
    }
    list(
        issues,
        m,
        "callbackUrls",
        None,
        &[Rule::Max(
            100,
            "Too big: expected array to have <=100 items",
        )],
        |issues, v| {
            let Value::String(s) = v else {
                // z.url({ error }): the error is the message of a value of the wrong type too.
                issues.fatal("callbackUrls", "A URL, like https://example.com/callback");
                return None;
            };
            let trimmed = js_trim(s);
            if url::Url::parse(trimmed).is_err() {
                issues.add("callbackUrls", "A URL, like https://example.com/callback");
                return Some(s.clone());
            }
            Some(
                trimmed
                    .chars()
                    .filter(|c| !matches!(c, '\t' | '\n' | '\r'))
                    .collect(),
            )
        },
    )
    .unwrap_or_default()
}

pub fn client(input: Option<&Value>) -> Result<ClientInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let id = if m.contains_key("id") {
        Some(client_id(&mut issues, m, "id"))
    } else {
        None
    };
    let name = text(
        &mut issues,
        m,
        "name",
        true,
        &[Rule::Matches(&POOL_NAME, NAME_RULE)],
    )
    .unwrap_or_default();
    let generate_secret = boolean(&mut issues, m, "generateSecret");
    let flows = enum_list(&mut issues, m, "flows", AUTH_FLOWS, None);
    let oauth_flows = enum_list(&mut issues, m, "oauthFlows", OAUTH_FLOWS, None);
    let scopes = list(
        &mut issues,
        m,
        "scopes",
        None,
        &[Rule::Max(50, "At most 50 scopes")],
        |issues, v| {
            text_of(
                issues,
                "scopes",
                Some(v),
                true,
                &[
                    Rule::Min(1, "Too small: expected string to have >=1 characters"),
                    Rule::Max(256, "Too big: expected string to have <=256 characters"),
                ],
            )
        },
    )
    .unwrap_or_default();
    let callback_urls = url_list(&mut issues, m);
    let access_minutes = whole(&mut issues, m, "accessMinutes", 5, 1440);
    let id_minutes = whole(&mut issues, m, "idMinutes", 5, 1440);
    let refresh_days = whole(&mut issues, m, "refreshDays", 1, 3650);
    if !issues.aborted() {
        if !oauth_flows.is_empty() && scopes.is_empty() {
            issues.add("scopes", "OAuth flows need at least one scope");
        }
        let has = |f: &str| oauth_flows.iter().any(|x| x == f);
        if has("client_credentials") && (oauth_flows.len() > 1 || !generate_secret) {
            issues.add(
                "oauthFlows",
                "Client credentials needs a client secret, and can't be mixed with code or implicit",
            );
        }
        if (has("code") || has("implicit")) && callback_urls.is_empty() {
            issues.add(
                "callbackUrls",
                "Code and implicit flows need a callback URL",
            );
        }
    }
    issues.finish()?;
    Ok(ClientInput {
        pool_id: pool,
        id,
        name,
        generate_secret,
        flows,
        oauth_flows,
        scopes,
        callback_urls,
        access_minutes,
        id_minutes,
        refresh_days,
    })
}

pub fn user(input: Option<&Value>) -> Result<UserInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let user = username(&mut issues, m);
    // z.union([z.email(), z.literal("")]): a string that isn't an address fails the email check
    // alone; anything else fails both, as "Invalid input".
    let email = match m.get("email") {
        Some(Value::String(s)) if s.is_empty() => String::new(),
        Some(Value::String(s)) => {
            if !EMAIL.is_match(s) {
                issues.add("email", "An email address");
            }
            s.clone()
        }
        _ => {
            issues.fatal("email", "Invalid input");
            String::new()
        }
    };
    let email_verified = boolean(&mut issues, m, "emailVerified");
    let pass = password(&mut issues, m);
    let permanent = boolean(&mut issues, m, "permanent");
    issues.finish()?;
    Ok(UserInput {
        pool_id: pool,
        username: user,
        email,
        email_verified,
        password: pass,
        permanent,
    })
}

pub fn user_action(input: Option<&Value>) -> Result<UserActionInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let action = m.get("action").and_then(Value::as_str).unwrap_or_default();
    let known = [
        "confirm",
        "enable",
        "disable",
        "set-password",
        "add-to-group",
        "remove-from-group",
    ];
    if !known.contains(&action) {
        let all: Vec<String> = known.iter().map(|k| format!("'{k}'")).collect();
        issues.fatal(
            "action",
            format!("Invalid discriminator value. Expected {}", all.join(" | ")),
        );
        return Err(issues.finish().unwrap_err());
    }
    let pool = pool_id(&mut issues, m, "poolId");
    let user = username(&mut issues, m);
    let action = match action {
        "confirm" => UserAction::Confirm,
        "enable" => UserAction::Enable,
        "disable" => UserAction::Disable,
        "set-password" => {
            let password = password(&mut issues, m);
            let permanent = boolean(&mut issues, m, "permanent");
            UserAction::SetPassword {
                password,
                permanent,
            }
        }
        "add-to-group" => UserAction::AddToGroup(group_name(&mut issues, m, "group")),
        _ => UserAction::RemoveFromGroup(group_name(&mut issues, m, "group")),
    };
    issues.finish()?;
    Ok(UserActionInput {
        pool_id: pool,
        username: user,
        action,
    })
}

pub fn group(input: Option<&Value>) -> Result<GroupInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let name = group_name(&mut issues, m, "name");
    let description = text(
        &mut issues,
        m,
        "description",
        true,
        &[Rule::Max(2048, "At most 2,048 characters")],
    )
    .unwrap_or_default();
    let precedence = match m.get("precedence") {
        Some(Value::Null) => None,
        value => {
            let n = number_int(&mut issues, value, "precedence", "Enter a number");
            if let Some(n) = n {
                issues.check(n >= 0, "precedence", "0 or more");
            }
            n
        }
    };
    let role_arn = role_or_null(&mut issues, m, "roleArn");
    issues.finish()?;
    Ok(GroupInput {
        pool_id: pool,
        name,
        description,
        precedence,
        role_arn,
    })
}

pub fn domain(input: Option<&Value>) -> Result<(String, String), AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let domain = text(
        &mut issues,
        m,
        "domain",
        true,
        &[Rule::Matches(
            &DOMAIN,
            "Lowercase letters, digits and -, at most 63",
        )],
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok((pool, domain))
}

fn identifier(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(
        issues,
        m,
        "identifier",
        true,
        &[Rule::Matches(
            &IDENTIFIER,
            "No spaces, quotes or backslashes, at most 256",
        )],
    )
    .unwrap_or_default()
}

pub fn resource_server(input: Option<&Value>) -> Result<ResourceServerInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let id = identifier(&mut issues, m);
    let name = text(
        &mut issues,
        m,
        "name",
        true,
        &[Rule::Matches(
            &SERVER_NAME,
            "Letters, digits, spaces and + = , . @ - _",
        )],
    )
    .unwrap_or_default();
    let scopes = list(
        &mut issues,
        m,
        "scopes",
        None,
        &[Rule::Max(100, "At most 100 scopes")],
        |issues, v| {
            let Value::Object(s) = v else {
                issues.fatal("scopes", zod::expected("object", Some(v)));
                return None;
            };
            let mut inner = Issues::default();
            let name = text(
                &mut inner,
                s,
                "name",
                true,
                &[Rule::Matches(
                    &SCOPE_NAME,
                    "No spaces, quotes, slashes or backslashes",
                )],
            );
            let description = text(
                &mut inner,
                s,
                "description",
                true,
                &[
                    Rule::Min(1, "Describe the scope"),
                    Rule::Max(256, "At most 256 characters"),
                ],
            );
            issues.nest("scopes", inner);
            Some(ScopeInput {
                name: name.unwrap_or_default(),
                description: description.unwrap_or_default(),
            })
        },
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok(ResourceServerInput {
        pool_id: pool,
        identifier: id,
        name,
        scopes,
    })
}

pub fn identity_pool(input: Option<&Value>) -> Result<IdentityPoolInput, AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let id = if m.contains_key("id") {
        Some(identity_pool_id(&mut issues, m, "id"))
    } else {
        None
    };
    let name = text(
        &mut issues,
        m,
        "name",
        true,
        &[Rule::Matches(
            &IDENTITY_POOL_NAME,
            "Letters, digits, spaces and _, at most 128",
        )],
    )
    .unwrap_or_default();
    let allow_unauthenticated = boolean(&mut issues, m, "allowUnauthenticated");
    let providers = list(
        &mut issues,
        m,
        "providers",
        None,
        &[Rule::Max(10, "At most 10 providers")],
        |issues, v| {
            let Value::Object(p) = v else {
                issues.fatal("providers", zod::expected("object", Some(v)));
                return None;
            };
            let mut inner = Issues::default();
            let pool = pool_id(&mut inner, p, "poolId");
            let client = client_id(&mut inner, p, "clientId");
            issues.nest("providers", inner);
            Some((pool, client))
        },
    )
    .unwrap_or_default();
    let authenticated_role_arn = role_or_null(&mut issues, m, "authenticatedRoleArn");
    let unauthenticated_role_arn = role_or_null(&mut issues, m, "unauthenticatedRoleArn");
    issues.finish()?;
    Ok(IdentityPoolInput {
        id,
        name,
        allow_unauthenticated,
        providers,
        authenticated_role_arn,
        unauthenticated_role_arn,
    })
}

pub fn trigger_permission(input: Option<&Value>) -> Result<(String, String), AppError> {
    let m = zod::object(input)?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let function = text(
        &mut issues,
        m,
        "functionName",
        true,
        &[Rule::Matches(&FUNCTION_NAME, "A function name")],
    )
    .unwrap_or_default();
    issues.finish()?;
    Ok((pool, function))
}

pub fn client_delete(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let id = client_id(&mut issues, m, "id");
    issues.finish()?;
    Ok((pool, id))
}

pub fn user_delete(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let user = username(&mut issues, m);
    issues.finish()?;
    Ok((pool, user))
}

pub fn group_delete(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let name = group_name(&mut issues, m, "name");
    issues.finish()?;
    Ok((pool, name))
}

pub fn resource_server_delete(q: &Value) -> Result<(String, String), AppError> {
    let m = zod::object(Some(q))?;
    let mut issues = Issues::default();
    let pool = pool_id(&mut issues, m, "poolId");
    let id = identifier(&mut issues, m);
    issues.finish()?;
    Ok((pool, id))
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: &AppError) -> Value {
        e.details
            .as_ref()
            .map(|d| d["fields"].clone())
            .unwrap_or_default()
    }

    #[test]
    fn checks_a_client() {
        let body = json!({
            "poolId": "us-east-1_abc", "name": "web", "generateSecret": false, "flows": [],
            "oauthFlows": ["client_credentials", "code"], "scopes": [], "callbackUrls": [],
            "accessMinutes": 60, "idMinutes": 60, "refreshDays": 30
        });
        let e = client(Some(&body)).unwrap_err();
        assert_eq!(e.message, "OAuth flows need at least one scope");
        assert_eq!(
            fields(&e),
            json!({
                "scopes": ["OAuth flows need at least one scope"],
                "oauthFlows": ["Client credentials needs a client secret, and can't be mixed with code or implicit"],
                "callbackUrls": ["Code and implicit flows need a callback URL"]
            })
        );
        let mut ok = body.clone();
        ok["oauthFlows"] = json!([]);
        ok["callbackUrls"] = json!([" https://example.com/cb "]);
        assert_eq!(
            client(Some(&ok)).unwrap().callback_urls,
            ["https://example.com/cb"]
        );
    }

    #[test]
    fn checks_numbers_as_zod_does() {
        let body = json!({ "poolId": "us-east-1_abc", "name": "g", "description": "", "precedence": 1.5, "roleArn": null });
        assert_eq!(
            fields(&group(Some(&body)).unwrap_err()),
            json!({ "precedence": ["A whole number"] })
        );
        let body = json!({ "poolId": "us-east-1_abc", "name": "g", "description": "", "precedence": -1, "roleArn": null });
        assert_eq!(
            fields(&group(Some(&body)).unwrap_err()),
            json!({ "precedence": ["0 or more"] })
        );
    }

    #[test]
    fn checks_an_action() {
        let e = user_action(Some(&json!({ "action": "nope" }))).unwrap_err();
        assert_eq!(
            e.message,
            "Invalid discriminator value. Expected 'confirm' | 'enable' | 'disable' | 'set-password' | 'add-to-group' | 'remove-from-group'"
        );
        let e = user(Some(&json!({ "poolId": "us-east-1_abc", "username": "a", "email": "nope", "emailVerified": true, "password": "p", "permanent": true }))).unwrap_err();
        assert_eq!(fields(&e), json!({ "email": ["An email address"] }));
    }
}
