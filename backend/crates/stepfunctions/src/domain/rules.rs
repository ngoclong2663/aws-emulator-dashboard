//! The pure rules of `web/src/server/stepfunctions/rules.ts`: a definition's states in run order
//! and what their tasks need from the role, an execution's steps from its history, and why it
//! ended as it did. Every text is the same as the Next.js layer's.

use std::{
    collections::{HashMap, HashSet},
    sync::LazyLock,
};

use regex::Regex;
use serde_json::{Map, Value};

use super::{
    json::{js_len, js_slice, parse},
    model::{Attempt, Catch, Check, HistoryEvent, StateInfo, Step, Waiting},
};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static LAMBDA_ARN: LazyLock<Regex> =
    LazyLock::new(|| re(r"^arn:aws:lambda:[^:]+:[0-9]{12}:function:([^:]+)"));
static PARTIAL_ARN: LazyLock<Regex> = LazyLock::new(|| re(r"^[0-9]{12}:function:([^:]+)"));
static QUEUE_URL: LazyLock<Regex> = LazyLock::new(|| re(r"/([0-9]{12})/([^/?#]+)/?$"));
static SUFFIX: LazyLock<Regex> = LazyLock::new(|| re(r"\.(waitForTaskToken|sync(:2)?)$"));
static DIRECT: LazyLock<Regex> = LazyLock::new(|| re(r"^arn:aws:lambda:[^:]+:[0-9]{12}:function:"));
static INTEGRATION: LazyLock<Regex> = LazyLock::new(|| re(r"^arn:aws:states:::(.+)$"));
static SERVICE: LazyLock<Regex> =
    LazyLock::new(|| re(r"^(sqs|sns|dynamodb|events|states):([A-Za-z0-9_]+)$"));
static SDK: LazyLock<Regex> = LazyLock::new(|| re(r"^aws-sdk:([A-Za-z0-9_]+):([A-Za-z0-9_]+)$"));
static TOKEN: LazyLock<Regex> = LazyLock::new(|| re(r"^[A-Za-z0-9+/=_-]{40,1024}$"));
static DENIED: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r#"is not authorized to perform: ([A-Za-z0-9_-]+:[A-Za-z0-9_*-]+) on resource: "?([^\s"]+?)"?(?: because|\s*\(|$)"#,
    )
});
static INVALID_PATH: LazyLock<Regex> = LazyLock::new(|| re(r"Invalid path '([^']+)'"));
static WHERE: LazyLock<Regex> = LazyLock::new(|| re(r"executing the state '([^']+)'"));
static CHOICE: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)choice state"));
static ACCOUNT: LazyLock<Regex> = LazyLock::new(|| re(r"^arn:aws:iam::([0-9]{12}):"));
static LOG_GROUP: LazyLock<Regex> = LazyLock::new(|| re(r":log-group:([^:]+)"));

type Json = Map<String, Value>;

fn obj(v: Option<&Value>) -> Option<&Json> {
    v.and_then(Value::as_object)
}

fn text(v: Option<&Value>) -> Option<String> {
    v.and_then(Value::as_str).map(str::to_owned)
}

fn texts(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|x| x.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

fn number(v: Option<&Value>) -> Option<f64> {
    v.and_then(Value::as_f64)
}

/// A value JavaScript would see as missing: absent or null (`??`).
fn present(v: Option<&Value>) -> Option<&Value> {
    v.filter(|x| !x.is_null())
}

/// The last part of a string split on `sep` (`s.split(sep).at(-1)`).
pub fn last_part(s: &str, sep: char) -> String {
    s.rsplit(sep).next().unwrap_or_default().to_owned()
}

// ---------------------------------------------------------------- numbers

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

/// Adds one to the last digit of a string of digits.
fn increment(digits: &str) -> String {
    let mut out: Vec<u8> = digits.bytes().collect();
    let mut i = out.len();
    loop {
        if i == 0 {
            out.insert(0, b'1');
            break;
        }
        i -= 1;
        if out[i] == b'9' {
            out[i] = b'0';
        } else {
            out[i] += 1;
            break;
        }
    }
    String::from_utf8(out).unwrap_or_default()
}

/// `n.toLocaleString("en-US", { maximumFractionDigits: max })`: ICU rounds the shortest decimal
/// form of the number half away from zero (1.15 is 1.2), and groups thousands.
pub fn locale(n: f64, max: usize) -> String {
    if !n.is_finite() {
        return if n.is_nan() {
            "NaN".into()
        } else if n > 0.0 {
            "∞".into()
        } else {
            "-∞".into()
        };
    }
    let shortest = format!("{}", n.abs());
    let (int, frac) = shortest.split_once('.').unwrap_or((&shortest, ""));
    let (int, frac) = if frac.len() > max {
        let up = frac.as_bytes()[max] >= b'5';
        let kept = format!("{int}{}", &frac[..max]);
        let rounded = if up { increment(&kept) } else { kept };
        let split = rounded.len() - max;
        (rounded[..split].to_owned(), rounded[split..].to_owned())
    } else {
        (int.to_owned(), frac.to_owned())
    };
    let frac = frac.trim_end_matches('0');
    let sign = if n < 0.0 { "-" } else { "" };
    if frac.is_empty() {
        format!("{sign}{}", group(&int))
    } else {
        format!("{sign}{}.{frac}", group(&int))
    }
}

/// `n.toLocaleString("en-US")`.
pub fn num(n: f64) -> String {
    locale(n, 3)
}

/// `${num(n)} ${n === 1 ? one : many}`, where many is one + "s".
pub fn plural(n: f64, one: &str) -> String {
    if n == 1.0 {
        format!("{} {one}", num(n))
    } else {
        format!("{} {one}s", num(n))
    }
}

/// `String(n)`.
pub fn js_string(n: f64) -> String {
    if n.is_nan() {
        return "NaN".into();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if n == 0.0 {
        return "0".into();
    }
    if n.abs() >= 1e21 || n.abs() < 1e-6 {
        let e = format!("{n:e}");
        return match e.split_once('e') {
            Some((m, x)) if !x.starts_with('-') => format!("{m}e+{x}"),
            _ => e,
        };
    }
    format!("{n}")
}

// ---------------------------------------------------------------- names and ARNs

/// "p24-fn" from a function name, ARN or partial ARN (with a version or alias).
pub fn function_of(v: &str) -> String {
    if let Some(m) = LAMBDA_ARN.captures(v) {
        return m[1].to_owned();
    }
    if let Some(m) = PARTIAL_ARN.captures(v) {
        return m[1].to_owned();
    }
    v.split(':').next().unwrap_or_default().to_owned()
}

/// An SQS queue URL as an ARN: https://host/<account>/<name> → arn:aws:sqs:<region>:<account>:<name>.
pub fn queue_arn_of(url: &str, region: &str) -> Option<String> {
    QUEUE_URL
        .captures(url)
        .map(|m| format!("arn:aws:sqs:{region}:{}:{}", &m[1], &m[2]))
}

/// The role's name: the last part of its ARN.
pub fn role_name_of(arn: &str) -> String {
    last_part(arn, '/')
}

/// "my-group" from a log group ARN (with or without its ":*").
pub fn log_group_of(arn: Option<&str>) -> Option<String> {
    arn.and_then(|a| LOG_GROUP.captures(a).map(|m| m[1].to_owned()))
}

/// The account of a role ARN, or the emulator's.
pub fn account_of_role(role_arn: &str) -> String {
    ACCOUNT
        .captures(role_arn)
        .map_or_else(|| "000000000000".to_owned(), |m| m[1].to_owned())
}

/// "us-east-1" and "000000000000" from any ARN.
pub fn arn_parts(arn: &str) -> (String, String) {
    let p: Vec<&str> = arn.split(':').collect();
    (
        p.get(3).copied().unwrap_or_default().to_owned(),
        p.get(4).copied().unwrap_or_default().to_owned(),
    )
}

/// The first character in upper case (`s[0].toUpperCase() + s.slice(1)`).
fn upper_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) => c.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// `s.length > max ? s.slice(0, max) + "…" : s`, in UTF-16 code units.
pub fn cap(s: Option<String>, max: usize) -> Option<String> {
    s.map(|s| {
        if js_len(&s) > max {
            format!("{}…", js_slice(&s, max))
        } else {
            s
        }
    })
}

// ---------------------------------------------------------------- the definition

#[derive(Debug, Clone, PartialEq)]
pub struct Need {
    pub action: String,
    pub resource: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TaskInfo {
    pub target: Option<String>,
    pub waits_for_token: bool,
    pub needs: Vec<Need>,
}

fn need(action: impl Into<String>, resource: impl Into<String>) -> Vec<Need> {
    vec![Need {
        action: action.into(),
        resource: resource.into(),
    }]
}

/// What a Task calls and the IAM actions its role needs, from its Resource and Parameters. A
/// parameter given by a path (`FunctionName.$`) is only known at run time, so its resource is "*".
pub fn task_info(resource: &str, params: Option<&Value>, region: &str, account: &str) -> TaskInfo {
    let empty = Json::new();
    let p = obj(params).unwrap_or(&empty);
    let waits_for_token = resource.ends_with(".waitForTaskToken");
    let base = SUFFIX.replace(resource, "");
    if DIRECT.is_match(resource) {
        let f = function_of(resource);
        return TaskInfo {
            target: Some(format!("Lambda function {f}")),
            waits_for_token: false,
            needs: need(
                "lambda:InvokeFunction",
                format!("arn:aws:lambda:{region}:{account}:function:{f}"),
            ),
        };
    }
    let Some(m) = INTEGRATION.captures(&base) else {
        return TaskInfo {
            target: None,
            waits_for_token,
            needs: vec![],
        };
    };
    let what = m[1].to_owned();
    let info = |target: String, needs: Vec<Need>| TaskInfo {
        target: Some(target),
        waits_for_token,
        needs,
    };
    if what == "lambda:invoke" {
        let f = text(p.get("FunctionName"))
            .filter(|n| !n.is_empty())
            .map(|n| function_of(&n))
            .filter(|f| !f.is_empty());
        return match f {
            Some(f) => info(
                format!("Lambda function {f}"),
                need(
                    "lambda:InvokeFunction",
                    format!("arn:aws:lambda:{region}:{account}:function:{f}"),
                ),
            ),
            None => info(
                "a Lambda function chosen at run time".into(),
                need("lambda:InvokeFunction", "*"),
            ),
        };
    }
    if let Some(s) = SERVICE.captures(&what) {
        let service = &s[1];
        let action = format!("{service}:{}", upper_first(&s[2]));
        return match service {
            "sqs" => {
                let arn = text(p.get("QueueUrl"))
                    .filter(|u| !u.is_empty())
                    .and_then(|u| queue_arn_of(&u, region));
                match arn {
                    Some(arn) => info(
                        format!("SQS queue {}", last_part(&arn, ':')),
                        need(action, arn),
                    ),
                    None => info("an SQS queue chosen at run time".into(), need(action, "*")),
                }
            }
            "sns" => {
                let topic = text(p.get("TopicArn"));
                let target = match topic.as_deref() {
                    Some(t) if !t.is_empty() => format!("SNS topic {}", last_part(t, ':')),
                    _ => "an SNS topic chosen at run time".into(),
                };
                info(target, need(action, topic.unwrap_or_else(|| "*".into())))
            }
            "dynamodb" => match text(p.get("TableName")).filter(|t| !t.is_empty()) {
                Some(table) => info(
                    format!("DynamoDB table {table}"),
                    need(
                        action,
                        format!("arn:aws:dynamodb:{region}:{account}:table/{table}"),
                    ),
                ),
                None => info(
                    "a DynamoDB table chosen at run time".into(),
                    need(action, "*"),
                ),
            },
            "events" => info(
                "EventBridge".into(),
                need(
                    action,
                    format!("arn:aws:events:{region}:{account}:event-bus/default"),
                ),
            ),
            _ => {
                let sm = text(p.get("StateMachineArn"));
                let target = match sm.as_deref() {
                    Some(t) if !t.is_empty() => format!("state machine {}", last_part(t, ':')),
                    _ => "a state machine chosen at run time".into(),
                };
                info(target, need(action, sm.unwrap_or_else(|| "*".into())))
            }
        };
    }
    if let Some(s) = SDK.captures(&what) {
        let op = upper_first(&s[2]);
        return info(
            format!("{} {op}", &s[1]),
            need(format!("{}:{op}", &s[1]), "*"),
        );
    }
    info(what, vec![])
}

fn retry_text(r: &Value) -> String {
    let Some(r) = r.as_object() else {
        return String::new();
    };
    let errors = texts(r.get("ErrorEquals")).join(", ");
    let errors = if errors.is_empty() {
        "no errors".to_owned()
    } else {
        errors
    };
    let max = number(r.get("MaxAttempts")).unwrap_or(3.0);
    let interval = number(r.get("IntervalSeconds")).unwrap_or(1.0);
    let rate = number(r.get("BackoffRate")).unwrap_or(2.0);
    format!(
        "{errors}: up to {}, {} apart, ×{}",
        plural(max, "more attempt"),
        plural(interval, "second"),
        js_string(rate)
    )
}

fn catches_of(state: &Json) -> Vec<Catch> {
    state
        .get("Catch")
        .and_then(Value::as_array)
        .map(|all| {
            all.iter()
                .filter_map(|c| {
                    let c = c.as_object()?;
                    Some(Catch {
                        errors: texts(c.get("ErrorEquals")),
                        next: c.get("Next")?.as_str()?.to_owned(),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn nexts_of(state: &Json) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut add = |v: Option<&Value>| {
        if let Some(s) = v.and_then(Value::as_str)
            && !out.iter().any(|o| o == s)
        {
            out.push(s.to_owned());
        }
    };
    add(state.get("Next"));
    if let Some(choices) = state.get("Choices").and_then(Value::as_array) {
        for c in choices {
            if let Some(c) = c.as_object() {
                add(c.get("Next"));
            }
        }
    }
    add(state.get("Default"));
    for c in catches_of(state) {
        add(Some(&Value::String(c.next)));
    }
    out
}

#[derive(Debug, Clone, PartialEq)]
pub struct Task {
    pub state: String,
    pub needs: Vec<Need>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Parsed {
    pub start_at: String,
    pub timeout_seconds: Option<f64>,
    pub states: Vec<StateInfo>,
    pub tasks: Vec<Task>,
}

/// The names reached from `start`, depth first, the main path before branches and catches.
fn run_order(all: &Json, start: Option<&str>) -> Vec<String> {
    let mut order: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let reachable = |name: &str, seen: &HashSet<String>| {
        !seen.contains(name) && all.get(name).is_some_and(Value::is_object)
    };
    let Some(start) = start else {
        return order;
    };
    if !reachable(start, &seen) {
        return order;
    }
    seen.insert(start.to_owned());
    order.push(start.to_owned());
    // Each frame: the state's next names, and how many were visited.
    let nexts = |name: &str| {
        all.get(name)
            .and_then(Value::as_object)
            .map(nexts_of)
            .unwrap_or_default()
    };
    let mut stack: Vec<(Vec<String>, usize)> = vec![(nexts(start), 0)];
    while let Some((names, i)) = stack.last_mut() {
        if *i >= names.len() {
            stack.pop();
            continue;
        }
        let name = names[*i].clone();
        *i += 1;
        if reachable(&name, &seen) {
            seen.insert(name.clone());
            order.push(name.clone());
            stack.push((nexts(&name), 0));
        }
    }
    order
}

fn walk(
    machine: &Json,
    depth: i64,
    parent: Option<&str>,
    region: &str,
    account: &str,
    out: &mut Parsed,
) {
    let empty = Json::new();
    let all = obj(machine.get("States")).unwrap_or(&empty);
    let order = run_order(all, machine.get("StartAt").and_then(Value::as_str));
    let reached: HashSet<&str> = order.iter().map(String::as_str).collect();
    let unreached: Vec<String> = all
        .keys()
        .filter(|n| !reached.contains(n.as_str()))
        .cloned()
        .collect();
    for name in order.iter().chain(unreached.iter()) {
        let Some(s) = all.get(name).and_then(Value::as_object) else {
            continue;
        };
        let kind = text(s.get("Type")).unwrap_or_else(|| "?".into());
        let resource = if kind == "Task" {
            text(s.get("Resource"))
        } else {
            None
        };
        let params = present(s.get("Parameters")).or_else(|| s.get("Arguments"));
        let info = resource
            .as_deref()
            .filter(|r| !r.is_empty())
            .map(|r| task_info(r, params, region, account));
        out.states.push(StateInfo {
            name: name.clone(),
            kind: kind.clone(),
            depth,
            parent: parent.map(str::to_owned),
            next: nexts_of(s),
            end: s.get("End") == Some(&Value::Bool(true)) || kind == "Succeed" || kind == "Fail",
            unreachable: !reached.contains(name.as_str()),
            resource: resource.clone(),
            target: info.as_ref().and_then(|i| i.target.clone()),
            waits_for_token: info.as_ref().is_some_and(|i| i.waits_for_token),
            retry: s
                .get("Retry")
                .and_then(Value::as_array)
                .map(|r| r.iter().map(retry_text).filter(|t| !t.is_empty()).collect())
                .unwrap_or_default(),
            catches: catches_of(s),
            timeout_seconds: number(s.get("TimeoutSeconds")),
        });
        if let Some(i) = info
            && !i.needs.is_empty()
        {
            out.tasks.push(Task {
                state: name.clone(),
                needs: i.needs,
            });
        }
        if kind == "Parallel"
            && let Some(branches) = s.get("Branches").and_then(Value::as_array)
        {
            for b in branches {
                if let Some(b) = b.as_object() {
                    walk(b, depth + 1, Some(name), region, account, out);
                }
            }
        }
        if kind == "Map" {
            let proc = obj(s.get("ItemProcessor")).or_else(|| obj(s.get("Iterator")));
            if let Some(p) = proc {
                walk(p, depth + 1, Some(name), region, account, out);
            }
        }
    }
}

/// The states of a definition in the order a run meets them: depth first from StartAt, the main
/// path before branches and catches; a Parallel's branches and a Map's steps come right after
/// their state, one level deeper. States never reached come last. Err: why it can't be read.
pub fn parse_definition(definition: &str, region: &str, account: &str) -> Result<Parsed, String> {
    let d = parse(definition)?;
    let start_at = d.get("StartAt").and_then(Value::as_str);
    let (Some(m), Some(start_at), Some(_)) = (d.as_object(), start_at, obj(d.get("States"))) else {
        return Err("The definition needs StartAt and States".into());
    };
    let mut out = Parsed {
        start_at: start_at.to_owned(),
        timeout_seconds: number(m.get("TimeoutSeconds")),
        ..Parsed::default()
    };
    walk(m, 0, None, region, account, &mut out);
    Ok(out)
}

fn look(machine: &Value, name: &str) -> Option<Json> {
    let states = obj(obj(Some(machine))?.get("States"))?;
    for (n, s) in states {
        let Some(s) = s.as_object() else {
            continue;
        };
        if n == name {
            return Some(s.clone());
        }
        let mut inner: Vec<&Value> = s
            .get("Branches")
            .and_then(Value::as_array)
            .map(|b| b.iter().collect())
            .unwrap_or_default();
        inner.extend(s.get("ItemProcessor"));
        inner.extend(s.get("Iterator"));
        for m in inner {
            if let Some(hit) = look(m, name) {
                return Some(hit);
            }
        }
    }
    None
}

/// The raw state of one state, found anywhere in the definition (inside branches too).
pub fn find_state(definition: &str, name: &str) -> Option<Json> {
    look(&parse(definition).ok()?, name)
}

/// The function a task called, from its state in the definition.
pub fn function_of_state(definition: Option<&str>, name: &str) -> Option<String> {
    let raw = find_state(definition?, name)?;
    let resource = text(raw.get("Resource")).unwrap_or_default();
    if resource.starts_with("arn:aws:lambda:") {
        return Some(function_of(&resource));
    }
    let params = present(raw.get("Parameters")).or_else(|| raw.get("Arguments"));
    let f = obj(params).and_then(|p| p.get("FunctionName")?.as_str().map(str::to_owned));
    match f {
        Some(f) if resource.starts_with("arn:aws:states:::lambda:invoke") => Some(function_of(&f)),
        _ => None,
    }
}

// ---------------------------------------------------------------- the history

fn ms_between(a: Option<&str>, b: Option<&str>) -> Option<i64> {
    Some(millis(b?)? - millis(a?)?)
}

/// Milliseconds since the epoch of an ISO time as `toISOString` writes it.
pub fn millis(iso: &str) -> Option<i64> {
    // YYYY-MM-DDTHH:MM:SS.mmmZ
    let b = iso.as_bytes();
    if b.len() != 24 || b[23] != b'Z' {
        return None;
    }
    let n = |r: std::ops::Range<usize>| iso.get(r)?.parse::<i64>().ok();
    let (y, mo, d) = (n(0..4)?, n(5..7)?, n(8..10)?);
    let (h, mi, s, ms) = (n(11..13)?, n(14..16)?, n(17..19)?, n(20..23)?);
    // Days from civil (Howard Hinnant).
    let y = if mo <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    Some(((days * 24 + h) * 60 + mi) * 60_000 + s * 1000 + ms)
}

/// Leaves of a JSON value, with strings that hold JSON opened too.
fn leaves(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) => {
            let t =
                s.trim_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}');
            if (t.starts_with('{') || t.starts_with('['))
                && js_len(t) < 300_000
                && let Ok(inner) = parse(t)
            {
                leaves(&inner, out);
                return;
            }
            out.push(s.clone());
        }
        Value::Array(a) => a.iter().for_each(|x| leaves(x, out)),
        Value::Object(m) => m.values().for_each(|x| leaves(x, out)),
        _ => {}
    }
}

/// The task tokens in a task's resolved parameters: long opaque strings.
pub fn tokens_in(parameters: Option<&str>) -> Vec<String> {
    let Some(p) = parameters.filter(|p| !p.is_empty()) else {
        return vec![];
    };
    let mut all = Vec::new();
    leaves(&Value::String(p.to_owned()), &mut all);
    let mut out: Vec<String> = Vec::new();
    for s in all {
        if TOKEN.is_match(&s) && !out.contains(&s) {
            out.push(s);
        }
    }
    out
}

const STATE_TYPES: &[&str] = &[
    "Task", "Pass", "Choice", "Wait", "Parallel", "Map", "Succeed", "Fail",
];

/// `/^(\w+)<suffix>$/`: the word before the suffix.
fn word_before<'a>(kind: &'a str, suffix: &str) -> Option<&'a str> {
    let w = kind.strip_suffix(suffix)?;
    (!w.is_empty() && w.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')).then_some(w)
}

struct Open {
    step: Step,
    scheduled: Option<String>,
    iterations: Vec<i64>,
}

/// The steps of an execution from its history, in event order. A Parallel or Map that was entered
/// and not yet exited holds the states entered meanwhile (one level deeper); an exit closes the
/// newest open step of that name. Task events belong to the task their previous event belongs to
/// when that task is still open (AWS links events per branch), otherwise to the newest open task
/// (the emulator links each event to the one before it).
pub fn steps_of(events: &[HistoryEvent], status: &str) -> (Vec<Step>, Option<Waiting>) {
    let mut steps: Vec<Open> = Vec::new();
    let mut owner: HashMap<i64, usize> = HashMap::new();
    let mut containers: Vec<usize> = Vec::new();
    for e in events {
        if let Some(kind) = word_before(&e.kind, "StateEntered")
            && STATE_TYPES.contains(&kind)
        {
            let mut iteration = None;
            for &c in containers.iter().rev() {
                if steps[c].step.kind == "Map" {
                    iteration = steps[c].iterations.iter().min().copied();
                    break;
                }
            }
            steps.push(Open {
                step: Step {
                    name: e.details.name.clone().unwrap_or_else(|| "?".into()),
                    kind: kind.to_owned(),
                    depth: containers.len() as i64,
                    iteration,
                    status: "running".into(),
                    entered: e.timestamp.clone(),
                    exited: None,
                    ms: None,
                    input: e.details.input.clone(),
                    output: None,
                    attempts: vec![],
                },
                scheduled: None,
                iterations: vec![],
            });
            let index = steps.len() - 1;
            owner.insert(e.id, index);
            if kind == "Parallel" || kind == "Map" {
                containers.push(index);
            }
            continue;
        }
        if let Some(kind) = word_before(&e.kind, "StateExited") {
            let name = e.details.name.as_deref();
            let found = (0..steps.len()).rev().find(|&i| {
                let s = &steps[i].step;
                s.exited.is_none() && s.kind == kind && name.is_none_or(|n| s.name == n)
            });
            let Some(index) = found else {
                continue;
            };
            owner.insert(e.id, index);
            let step = &mut steps[index].step;
            step.exited = e.timestamp.clone();
            step.ms = ms_between(step.entered.as_deref(), e.timestamp.as_deref());
            step.output = e.details.output.clone();
            step.status = match step.attempts.last() {
                Some(a) if !a.ok => "caught".into(),
                _ => "succeeded".into(),
            };
            if let Some(at) = containers.iter().rposition(|&c| c == index) {
                containers.remove(at);
            }
            continue;
        }
        if matches!(
            e.kind.as_str(),
            "MapIterationStarted"
                | "MapIterationSucceeded"
                | "MapIterationFailed"
                | "MapIterationAborted"
        ) {
            let name = e.details.name.as_deref();
            let map = containers.iter().rev().copied().find(|&i| {
                steps[i].step.kind == "Map" && name.is_none_or(|n| steps[i].step.name == n)
            });
            if let (Some(m), Some(index)) = (map, e.details.index) {
                if e.kind == "MapIterationStarted" {
                    steps[m].iterations.push(index);
                } else {
                    steps[m].iterations.retain(|&i| i != index);
                }
            }
            continue;
        }
        if !e.kind.starts_with("Task") {
            continue;
        }
        let linked = e.previous_id.and_then(|p| owner.get(&p).copied());
        let index = match linked {
            Some(l) if steps[l].step.kind == "Task" && steps[l].step.exited.is_none() => Some(l),
            _ => (0..steps.len())
                .rev()
                .find(|&i| steps[i].step.kind == "Task" && steps[i].step.exited.is_none()),
        };
        let Some(index) = index else {
            continue;
        };
        owner.insert(e.id, index);
        let open = &mut steps[index];
        let fresh = |ts: &Option<String>| Attempt {
            started: ts.clone(),
            ended: None,
            ok: false,
            error: None,
            cause: None,
        };
        match e.kind.as_str() {
            "TaskScheduled" => {
                open.scheduled = e.details.parameters.clone();
                open.step.attempts.push(fresh(&e.timestamp));
            }
            "TaskSucceeded" | "TaskFailed" | "TaskTimedOut" | "TaskSubmitFailed"
            | "TaskStartFailed" => {
                let reuse = matches!(open.step.attempts.last(), Some(a) if a.ended.is_none());
                if !reuse {
                    open.step.attempts.push(fresh(&e.timestamp));
                }
                if let Some(a) = open.step.attempts.last_mut() {
                    a.ended = e.timestamp.clone();
                    a.ok = e.kind == "TaskSucceeded";
                    if !a.ok {
                        a.error = e.details.error.clone().or_else(|| {
                            (e.kind == "TaskTimedOut").then(|| "States.Timeout".to_owned())
                        });
                        a.cause = e.details.cause.clone();
                    }
                }
            }
            _ => {}
        }
    }
    let running = status == "RUNNING" || status == "PENDING_REDRIVE";
    for s in &mut steps {
        if s.step.exited.is_none() {
            s.step.status = if running {
                "running"
            } else if s.step.kind == "Succeed" {
                "succeeded"
            } else {
                "failed"
            }
            .into();
        }
    }
    // The newest task still waiting for its token.
    let mut waiting = None;
    if running {
        for s in steps.iter().rev() {
            if s.step.exited.is_some() || s.step.kind != "Task" {
                continue;
            }
            let tokens = tokens_in(s.scheduled.as_deref());
            if !tokens.is_empty() {
                waiting = Some(Waiting {
                    state: s.step.name.clone(),
                    tokens,
                    since: s
                        .step
                        .attempts
                        .last()
                        .and_then(|a| a.started.clone())
                        .or_else(|| s.step.entered.clone()),
                });
                break;
            }
        }
    }
    (steps.into_iter().map(|s| s.step).collect(), waiting)
}

// ---------------------------------------------------------------- why

/// "is not authorized to perform: lambda:InvokeFunction on resource: arn:…", from an AccessDenied
/// cause.
pub fn denied_of(cause: Option<&str>) -> Option<(String, String)> {
    let m = DENIED.captures(cause?)?;
    Some((m[1].to_owned(), m[2].to_owned()))
}

/// A Lambda function's own error, from a TaskFailed cause: {"errorType":…,"errorMessage":…}.
pub fn function_error_of(cause: Option<&str>) -> Option<(String, String)> {
    let c = parse(cause?).ok()?;
    let c = c.as_object()?;
    let kind = c.get("errorType").and_then(Value::as_str);
    let message = c.get("errorMessage").and_then(Value::as_str);
    if kind.is_none() && message.is_none() {
        return None;
    }
    Some((
        kind.unwrap_or("Error").to_owned(),
        message.unwrap_or_default().to_owned(),
    ))
}

fn matches(errors: &[String], error: &str) -> bool {
    let has = |e: &str| errors.iter().any(|x| x == e);
    has(error)
        || has("States.ALL")
        || (has("States.TaskFailed")
            && error != "States.Timeout"
            && !error.starts_with("States.Runtime"))
}

/// Whether a raw state is a task that waits for a callback with its token.
fn waits_for_token(raw: Option<&Json>) -> bool {
    raw.and_then(|r| r.get("Resource"))
        .and_then(Value::as_str)
        .is_some_and(|r| r.ends_with(".waitForTaskToken"))
}

pub struct ExplainInput<'a> {
    pub status: &'a str,
    pub error: Option<&'a str>,
    pub cause: Option<&'a str>,
    pub definition: Option<&'a str>,
    pub role_name: &'a str,
    pub steps: &'a [Step],
    pub waiting: Option<&'a Waiting>,
    pub ms: Option<i64>,
    pub redrive_count: i64,
}

fn short(s: &str) -> String {
    if js_len(s) > 300 {
        format!("{}…", js_slice(s, 300))
    } else {
        s.to_owned()
    }
}

/// Ends a sentence with a period unless it already ends with one (or ? or !).
fn stop(s: &str) -> String {
    if s.ends_with(['.', '?', '!', '…']) {
        s.to_owned()
    } else {
        format!("{s}.")
    }
}

/// A JavaScript string is truthy when it isn't empty.
fn truthy(s: Option<&str>) -> Option<&str> {
    s.filter(|s| !s.is_empty())
}

fn check(step: &str, result: &str, text: String) -> Check {
    Check {
        step: step.to_owned(),
        result: result.to_owned(),
        text,
    }
}

/// ": <cause>." when there is a cause, "." otherwise.
fn cause_tail(cause: Option<&str>) -> String {
    match truthy(cause) {
        Some(c) => format!(": {}", stop(&short(c))),
        None => ".".into(),
    }
}

/// The checks that say why an execution ended as it did, and one sentence: the verdict.
pub fn explain_execution(x: &ExplainInput) -> (String, Vec<Check>) {
    let mut checks: Vec<Check> = Vec::new();
    let seconds =
        x.ms.map(|ms| format!("{} s", locale(ms as f64 / 1000.0, 1)));
    // Every task that failed and was retried or caught, in order.
    for s in x.steps {
        let failed: Vec<&Attempt> = s
            .attempts
            .iter()
            .filter(|a| !a.ok && truthy(a.ended.as_deref()).is_some())
            .collect();
        let Some(last) = failed.last() else {
            continue;
        };
        let error = last.error.clone().unwrap_or_else(|| "an error".into());
        let raw = x.definition.and_then(|d| find_state(d, &s.name));
        let cause = last.cause.as_deref();
        if let Some((action, resource)) = denied_of(cause) {
            checks.push(check(
                &s.name,
                "fail",
                format!(
                    "The role {} may not {action} on {resource}: add that action to the role's policy.",
                    x.role_name
                ),
            ));
        } else if let Some((kind, message)) = function_error_of(cause) {
            let tail = if message.is_empty() {
                String::new()
            } else {
                format!(": {}", short(&message))
            };
            checks.push(check(
                &s.name,
                "fail",
                format!("The function raised {kind}{tail}."),
            ));
        } else if error == "States.Timeout" {
            let limit = raw
                .as_ref()
                .and_then(|r| number(r.get("TimeoutSeconds")))
                .map(|t| format!(" ({} s)", num(t)))
                .unwrap_or_default();
            let text = if waits_for_token(raw.as_ref()) {
                format!(
                    "No callback came within its TimeoutSeconds{limit}: nothing sent SendTaskSuccess or SendTaskFailure with its task token."
                )
            } else {
                format!("The task ran longer than its TimeoutSeconds{limit}.")
            };
            checks.push(check(&s.name, "fail", text));
        } else if waits_for_token(raw.as_ref()) && !error.starts_with("States.") {
            checks.push(check(
                &s.name,
                "fail",
                format!(
                    "The callback answered with SendTaskFailure, error {error}{}",
                    cause_tail(cause)
                ),
            ));
        } else {
            checks.push(check(
                &s.name,
                "fail",
                format!("The task failed with {error}{}", cause_tail(cause)),
            ));
        }
        let retriers: Vec<&Json> = raw
            .as_ref()
            .and_then(|r| r.get("Retry"))
            .and_then(Value::as_array)
            .map(|r| r.iter().filter_map(Value::as_object).collect())
            .unwrap_or_default();
        let retrier = retriers
            .iter()
            .find(|r| matches(&texts(r.get("ErrorEquals")), &error));
        let attempts = s.attempts.len() as f64;
        let any_ok = s.attempts.iter().any(|a| a.ok);
        if let Some(r) = retrier {
            let max = number(r.get("MaxAttempts")).map_or_else(|| "3".to_owned(), js_string);
            checks.push(check(
                &s.name,
                "info",
                format!(
                    "Its Retry for {} ran it {} (MaxAttempts {max}): {} failed{}.",
                    texts(r.get("ErrorEquals")).join(", "),
                    plural(attempts - 1.0, "more time"),
                    plural(failed.len() as f64, "attempt"),
                    if any_ok { ", then one succeeded" } else { "" }
                ),
            ));
        } else if !any_ok {
            let text = if retriers.is_empty() {
                "It has no Retry, so it wasn't tried again.".to_owned()
            } else {
                format!("None of its Retry rules matches {error}.")
            };
            checks.push(check(&s.name, "info", text));
        }
        if !any_ok {
            let catchers: Vec<&Json> = raw
                .as_ref()
                .and_then(|r| r.get("Catch"))
                .and_then(Value::as_array)
                .map(|r| r.iter().filter_map(Value::as_object).collect())
                .unwrap_or_default();
            let catcher = catchers
                .iter()
                .find(|c| matches(&texts(c.get("ErrorEquals")), &error));
            match catcher {
                Some(c) if s.status == "caught" => checks.push(check(
                    &s.name,
                    "info",
                    format!(
                        "Its Catch for {} sent the error to {}.",
                        texts(c.get("ErrorEquals")).join(", "),
                        text(c.get("Next")).unwrap_or_else(|| "?".into())
                    ),
                )),
                _ if s.status != "running" => {
                    let text = if catchers.is_empty() {
                        "It has no Catch, so the execution failed.".to_owned()
                    } else {
                        format!("None of its Catch rules matches {error}, so the execution failed.")
                    };
                    checks.push(check(&s.name, "info", text));
                }
                _ => {}
            }
        }
    }
    let last_step = x.steps.iter().rfind(|s| s.depth == 0);
    let error = truthy(x.error);
    match x.status {
        "SUCCEEDED" => {
            let n = x.steps.len() as f64;
            let verdict = if x.redrive_count > 0 {
                format!(
                    "Succeeded after {}, through {}.",
                    plural(x.redrive_count as f64, "redrive"),
                    plural(n, "state")
                )
            } else {
                let took = seconds.map(|s| format!(" in {s}")).unwrap_or_default();
                format!("Succeeded{took}, through {}.", plural(n, "state"))
            };
            for c in &mut checks {
                if c.result == "fail" {
                    c.result = "info".into();
                }
            }
            return (verdict, checks);
        }
        "RUNNING" | "PENDING_REDRIVE" => {
            if let Some(w) = x.waiting {
                let text = format!(
                    "The state {} waits for a callback: send success or failure with its task token.",
                    w.state
                );
                checks.push(check(&w.state, "info", text.clone()));
                return (text, checks);
            }
            let open = x.steps.iter().rfind(|s| s.status == "running");
            let text = match open {
                Some(o) if o.kind == "Wait" => format!("The state {} is waiting.", o.name),
                Some(o) => format!("Running the state {}.", o.name),
                None => "Running.".into(),
            };
            return (text, checks);
        }
        "ABORTED" => {
            let with = error.map(|e| format!(" with {e}")).unwrap_or_default();
            let text = format!("Stopped by StopExecution{with}{}", cause_tail(x.cause));
            checks.push(check("Execution", "fail", text.clone()));
            return (text, checks);
        }
        "TIMED_OUT" => {
            let text =
                "The execution ran longer than the state machine's TimeoutSeconds.".to_owned();
            checks.push(check("Execution", "fail", text.clone()));
            return (text, checks);
        }
        _ => {}
    }
    // FAILED
    if x.error == Some("States.Runtime") {
        let cause = truthy(x.cause);
        let path = cause.and_then(|c| INVALID_PATH.captures(c).map(|m| m[1].to_owned()));
        let place = cause.and_then(|c| WHERE.captures(c).map(|m| m[1].to_owned()));
        let choice = cause.is_some_and(|c| CHOICE.is_match(c));
        let text = match path {
            Some(p) => format!(
                "The state {} read {p}, which isn't in its input{}. States.Runtime fails the execution, and no Retry or Catch can handle it.",
                place.as_deref().unwrap_or("?"),
                if choice {
                    ": guard the rule with IsPresent"
                } else {
                    ""
                }
            ),
            None => format!(
                "A runtime error failed the execution: {}. No Retry or Catch can handle it.",
                short(x.cause.unwrap_or("States.Runtime"))
            ),
        };
        checks.push(check(
            place.as_deref().unwrap_or("Execution"),
            "fail",
            text.clone(),
        ));
        return (text, checks);
    }
    if let Some(last) = last_step.filter(|s| s.kind == "Fail") {
        let with = error.map(|e| format!(", with {e}")).unwrap_or_default();
        let text = format!(
            "It ended in the Fail state {}{with}{}",
            last.name,
            cause_tail(x.cause)
        );
        checks.push(check(&last.name, "fail", text.clone()));
        let first = checks
            .iter()
            .find(|c| c.result == "fail" && c.step != last.name);
        let verdict = match first {
            Some(f) => format!("{} {text}", f.text),
            None => text,
        };
        return (verdict, checks);
    }
    if let Some(first) = checks.iter().find(|c| c.result == "fail") {
        return (format!("{}: {}", first.step, first.text), checks);
    }
    let with = error.map(|e| format!(" with {e}")).unwrap_or_default();
    let text = format!("Failed{with}{}", cause_tail(x.cause));
    checks.push(check("Execution", "fail", text.clone()));
    (text, checks)
}

#[cfg(test)]
#[path = "rules_tests.rs"]
mod tests;
