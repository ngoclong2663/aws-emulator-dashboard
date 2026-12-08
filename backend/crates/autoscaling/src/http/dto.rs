//! The checks of `web/src/features/autoscaling/schemas/autoscaling-schemas.ts`, with the same
//! messages, in the same order.

use std::sync::LazyLock;

use cloudwatch::http::checks::{Rule, dimensions, enum_or, list, number, text, text_of};
use regex::Regex;
use serde_json::{Map, Value};
use shared::{
    error::AppError,
    zod::{self, Issues},
};

use crate::domain::{
    CompleteHookInput, CustomMetric, ExecuteInput, GroupInput, HookInput, MetricDimension,
    PolicyInput, PolicyKind, RefreshInput, ScheduledInput, StandbyInput, Step,
};

fn re(pattern: &str) -> Regex {
    Regex::new(pattern).expect("a valid pattern")
}

static NO_COLON: LazyLock<Regex> = LazyLock::new(|| re(r"^[^:]+$"));
static INSTANCE_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^i-[0-9a-f]{8,17}$"));
static TEMPLATE_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^lt-[0-9a-f]{8,17}$"));
static TEMPLATE_VERSION: LazyLock<Regex> =
    LazyLock::new(|| re(r"^(\$Latest|\$Default|[1-9][0-9]*)$"));
static SUBNET_ID: LazyLock<Regex> = LazyLock::new(|| re(r"^subnet-[0-9a-f]{8,17}$"));
static TARGET_GROUP: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^arn:aws[A-Za-z0-9_-]*:elasticloadbalancing:[a-z0-9-]+:[0-9]{12}:targetgroup/[^\n\r\u{2028}\u{2029}]+",
    )
});
/// Zod's `z.iso.datetime({ offset: true })`: seconds required, a fraction of any length, Z or an
/// offset.
static ISO_TIME: LazyLock<Regex> = LazyLock::new(|| {
    let date = r"(?:(?:[0-9][0-9][2468][048]|[0-9][0-9][13579][26]|[0-9][0-9]0[48]|[02468][048]00|[13579][26]00)-02-29|[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|(?:02)-(?:0[1-9]|1[0-9]|2[0-8])))";
    let time = r"(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?";
    re(&format!(
        r"^{date}T(?:{time}(?:Z|([+-](?:[01][0-9]|2[0-3]):[0-5][0-9])))$"
    ))
});
static ISO_PARTS: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?(?:Z|([+-])([0-9]{2}):([0-9]{2}))$",
    )
});

const PROCESSES: &[&str] = &[
    "Launch",
    "Terminate",
    "AddToLoadBalancer",
    "AlarmNotification",
    "AZRebalance",
    "HealthCheck",
    "InstanceRefresh",
    "ReplaceUnhealthy",
    "ScheduledActions",
];
const ADJUSTMENT_TYPES: &[&str] = &[
    "ChangeInCapacity",
    "ExactCapacity",
    "PercentChangeInCapacity",
];
const PREDEFINED: &[&str] = &[
    "ASGAverageCPUUtilization",
    "ASGAverageNetworkIn",
    "ASGAverageNetworkOut",
];
const TRANSITIONS: &[&str] = &[
    "autoscaling:EC2_INSTANCE_LAUNCHING",
    "autoscaling:EC2_INSTANCE_TERMINATING",
];
const HOOK_RESULTS: &[&str] = &["CONTINUE", "ABANDON"];
const STATS: &[&str] = &["Average", "Sum", "Minimum", "Maximum", "SampleCount"];
const POLICY_TYPES: &[&str] = &["TargetTrackingScaling", "StepScaling", "SimpleScaling"];
const WHOLE: &str = "Enter a whole number";
const NUMBER: &str = "Enter a number";
const TIME: &str = "A date and time such as 2026-12-08T09:00:00Z";

/// `name(what)`: trimmed, 1 to 255 characters, no colons.
fn name_of(issues: &mut Issues, m: &Map<String, Value>, field: &str, what: &str) -> String {
    let empty = format!("Enter a {what} name");
    let rules = [
        Rule::Min(1, &empty),
        Rule::Max(255, "At most 255 characters"),
        Rule::Matches(&NO_COLON, "No colons"),
    ];
    text(issues, m, field, true, &rules).unwrap_or_default()
}

fn instance_rules() -> [Rule<'static>; 1] {
    [Rule::Matches(
        &INSTANCE_ID,
        "An instance ID such as i-0123456789abcdef0",
    )]
}

fn instance_id(issues: &mut Issues, m: &Map<String, Value>) -> String {
    text(issues, m, "instanceId", true, &instance_rules()).unwrap_or_default()
}

/// `z.number({ error }).int(message)`: one message for both; None after a type error.
fn whole(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<i64> {
    match m.get(field) {
        Some(v @ Value::Number(_)) => {
            let n = v.as_number().and_then(|n| {
                n.as_i64().or_else(|| {
                    let f = n.as_f64()?;
                    (f.fract() == 0.0 && f.abs() <= 9_007_199_254_740_991.0).then_some(f as i64)
                })
            });
            if n.is_none() {
                issues.fatal(field, WHOLE);
            }
            n
        }
        _ => {
            issues.fatal(field, WHOLE);
            None
        }
    }
}

/// `count(max)` (a whole number from 0 to `max`), with `.default()` or `.optional()` when
/// `absent` says what an absent value is: None for required.
fn count(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    max: i64,
    absent: Option<Option<i64>>,
) -> Option<i64> {
    if m.get(field).is_none()
        && let Some(value) = absent
    {
        return value;
    }
    let n = whole(issues, m, field)?;
    issues.check(n >= 0, field, "At least 0");
    issues.check(n <= max, field, &format!("At most {max}"));
    Some(n)
}

fn int32(n: Option<i64>) -> i32 {
    n.unwrap_or_default()
        .clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32
}

fn opt_int32(n: Option<i64>) -> Option<i32> {
    n.map(|n| int32(Some(n)))
}

/// `z.boolean().default(value)`.
fn boolean_or(issues: &mut Issues, m: &Map<String, Value>, field: &str, value: bool) -> bool {
    match m.get(field) {
        None => value,
        Some(_) => issues.boolean(m, field).unwrap_or(value),
    }
}

/// `z.number({ error: "Enter a number" }).optional()`.
fn opt_number(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<f64> {
    m.get(field)?;
    number(issues, m, field, Some(NUMBER))
}

/// `z.enum(options)` on one item of a list, reported under `field`.
fn option_of(issues: &mut Issues, field: &str, value: &Value, options: &[&str]) -> Option<String> {
    let mut one = Map::new();
    one.insert(field.to_owned(), value.clone());
    issues.one_of(&one, field, options)
}

/// A query flag: "true" or "false"; absent: false.
fn flag(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> bool {
    enum_or(issues, m, field, &["true", "false"], "false").as_deref() == Some("true")
}

pub fn group_query(query: &Value) -> Result<String, AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let name = name_of(&mut issues, m, "name", "group");
    issues.finish()?;
    Ok(name)
}

pub fn group_delete(query: &Value) -> Result<(String, bool), AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let name = name_of(&mut issues, m, "name", "group");
    let force = flag(&mut issues, m, "force");
    issues.finish()?;
    Ok((name, force))
}

/// `{ group, name }` of a policy, scheduled action or hook (`what`).
pub fn child_query(query: &Value, what: &str) -> Result<(String, String), AppError> {
    let m = zod::object(Some(query))?;
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let name = name_of(&mut issues, m, "name", what);
    issues.finish()?;
    Ok((group, name))
}

/// `groupSchema`: its fields, then (without a type error) the bounds.
pub fn group(body: Option<&Value>) -> Result<GroupInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let create = boolean_or(&mut issues, m, "create", false);
    let name = name_of(&mut issues, m, "name", "group");
    let template_id = text(
        &mut issues,
        m,
        "templateId",
        true,
        &[Rule::Matches(&TEMPLATE_ID, "Pick a launch template")],
    );
    let version_rules = [Rule::Matches(
        &TEMPLATE_VERSION,
        "$Latest, $Default or a version number",
    )];
    let template_version = match m.get("templateVersion") {
        None => Some("$Latest".to_owned()),
        Some(_) => text(&mut issues, m, "templateVersion", true, &version_rules),
    };
    let subnet_rules = [Rule::Matches(&SUBNET_ID, "A subnet ID")];
    let subnet_ids = list(
        &mut issues,
        m,
        "subnetIds",
        None,
        &[
            Rule::Min(1, "Pick at least one subnet"),
            Rule::Max(16, "At most 16 subnets"),
        ],
        |issues, v| text_of(issues, "subnetIds", Some(v), false, &subnet_rules),
    );
    let min = count(&mut issues, m, "min", 1000, None);
    let max = count(&mut issues, m, "max", 1000, None);
    let desired = count(&mut issues, m, "desired", 1000, None);
    let health_check_type = enum_or(&mut issues, m, "healthCheckType", &["EC2", "ELB"], "EC2");
    let grace = count(&mut issues, m, "healthCheckGrace", 7200, Some(Some(300)));
    let arn_rules = [Rule::Matches(&TARGET_GROUP, "A target group ARN")];
    let target_group_arns = list(
        &mut issues,
        m,
        "targetGroupArns",
        Some(vec![]),
        &[Rule::Max(10, "At most 10 target groups")],
        |issues, v| text_of(issues, "targetGroupArns", Some(v), false, &arn_rules),
    );
    if !issues.aborted()
        && let (Some(min), Some(max), Some(desired)) = (min, max, desired)
    {
        issues.check(max >= min, "max", "At least the minimum");
        issues.check(
            desired >= min && desired <= max,
            "desired",
            "Between the minimum and the maximum",
        );
    }
    issues.finish()?;
    Ok(GroupInput {
        create,
        name,
        template_id: template_id.unwrap_or_default(),
        template_version: template_version.unwrap_or_default(),
        subnet_ids: subnet_ids.unwrap_or_default(),
        min: int32(min),
        max: int32(max),
        desired: int32(desired),
        health_check_type: health_check_type.unwrap_or_default(),
        health_check_grace: int32(grace),
        target_group_arns: target_group_arns.unwrap_or_default(),
    })
}

pub fn capacity(body: Option<&Value>) -> Result<(String, i32), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = name_of(&mut issues, m, "name", "group");
    let desired = count(&mut issues, m, "desired", 1000, None);
    issues.finish()?;
    Ok((name, int32(desired)))
}

pub fn processes(body: Option<&Value>) -> Result<(String, Vec<String>, bool), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = name_of(&mut issues, m, "name", "group");
    let processes = list(
        &mut issues,
        m,
        "processes",
        None,
        &[Rule::Min(1, "Pick at least one process")],
        |issues, v| option_of(issues, "processes", v, PROCESSES),
    );
    let suspend = issues.boolean(m, "suspend");
    issues.finish()?;
    Ok((
        name,
        processes.unwrap_or_default(),
        suspend.unwrap_or_default(),
    ))
}

pub fn refresh(body: Option<&Value>) -> Result<RefreshInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let name = name_of(&mut issues, m, "name", "group");
    let min_healthy = count(&mut issues, m, "minHealthyPercentage", 100, Some(Some(90)));
    let warmup = count(&mut issues, m, "warmup", 3600, Some(None));
    issues.finish()?;
    Ok(RefreshInput {
        name,
        min_healthy_percentage: int32(min_healthy),
        warmup: opt_int32(warmup),
    })
}

/// `healthSchema` (`healthy`) and `terminateSchema` (`decrement`): an instance and a flag.
pub fn instance_flag(body: Option<&Value>, field: &str) -> Result<(String, bool), AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let id = instance_id(&mut issues, m);
    let value = issues.boolean(m, field);
    issues.finish()?;
    Ok((id, value.unwrap_or_default()))
}

pub fn standby(body: Option<&Value>) -> Result<StandbyInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let rules = instance_rules();
    let ids = list(
        &mut issues,
        m,
        "instanceIds",
        None,
        &[
            Rule::Min(1, "Pick an instance"),
            Rule::Max(20, "At most 20 instances"),
        ],
        |issues, v| text_of(issues, "instanceIds", Some(v), true, &rules),
    );
    let enter = issues.boolean(m, "enter");
    let decrement = boolean_or(&mut issues, m, "decrement", false);
    issues.finish()?;
    Ok(StandbyInput {
        group,
        instance_ids: ids.unwrap_or_default(),
        enter: enter.unwrap_or_default(),
        decrement,
    })
}

pub fn execute(body: Option<&Value>) -> Result<ExecuteInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let policy = name_of(&mut issues, m, "policy", "policy");
    let honor_cooldown = boolean_or(&mut issues, m, "honorCooldown", false);
    let metric_value = opt_number(&mut issues, m, "metricValue");
    let breach_threshold = opt_number(&mut issues, m, "breachThreshold");
    issues.finish()?;
    Ok(ExecuteInput {
        group,
        policy,
        honor_cooldown,
        metric_value,
        breach_threshold,
    })
}

/// `bound`: a number or null, required.
fn bound(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<f64> {
    match m.get(field) {
        Some(Value::Null) => None,
        _ => number(issues, m, field, Some(NUMBER)),
    }
}

fn step_of(issues: &mut Issues, v: &Value) -> Option<Step> {
    let Value::Object(s) = v else {
        issues.fatal("steps", zod::expected("object", Some(v)));
        return None;
    };
    let mut inner = Issues::default();
    let lower = bound(&mut inner, s, "lower");
    let upper = bound(&mut inner, s, "upper");
    let adjustment = whole(&mut inner, s, "adjustment");
    if !inner.aborted() && lower.is_none() && upper.is_none() {
        inner.add("steps", "Give a lower or an upper bound");
    }
    issues.nest("steps", inner);
    Some(Step {
        lower,
        upper,
        adjustment: int32(adjustment),
    })
}

/// `magnitude`: a whole number of at least 1, optional.
fn magnitude(issues: &mut Issues, m: &Map<String, Value>) -> Option<i64> {
    let n = issues.opt_int(m, "minAdjustmentMagnitude")?;
    issues.check(n >= 1, "minAdjustmentMagnitude", "At least 1");
    Some(n)
}

fn custom_of(issues: &mut Issues, m: &Map<String, Value>) -> Option<CustomMetric> {
    let value = m.get("custom")?;
    let c = match value {
        Value::Null => return None,
        Value::Object(c) => c,
        other => {
            issues.fatal("custom", zod::expected("object", Some(other)));
            return None;
        }
    };
    let mut inner = Issues::default();
    let namespace = text(
        &mut inner,
        c,
        "namespace",
        true,
        &[
            Rule::Min(1, "Enter a namespace"),
            Rule::Max(255, "At most 255 characters"),
        ],
    );
    let name = text(
        &mut inner,
        c,
        "name",
        true,
        &[
            Rule::Min(1, "Enter a metric name"),
            Rule::Max(255, "At most 255 characters"),
        ],
    );
    let stat = enum_or(&mut inner, c, "stat", STATS, "Average");
    let dims = dimensions(&mut inner, c);
    issues.nest("custom", inner);
    Some(CustomMetric {
        namespace: namespace.unwrap_or_default(),
        name: name.unwrap_or_default(),
        stat: stat.unwrap_or_default(),
        dimensions: dims
            .into_iter()
            .map(|d| MetricDimension {
                name: d.name,
                value: d.value,
            })
            .collect(),
    })
}

/// `policySchema`: a union on `type`.
pub fn policy(body: Option<&Value>) -> Result<PolicyInput, AppError> {
    let m = zod::object(body)?;
    let kind = m.get("type").and_then(Value::as_str).unwrap_or_default();
    if !POLICY_TYPES.contains(&kind) {
        let all: Vec<String> = POLICY_TYPES.iter().map(|t| format!("'{t}'")).collect();
        let mut refused = Issues::default();
        refused.fatal(
            "type",
            format!("Invalid discriminator value. Expected {}", all.join(" | ")),
        );
        refused.finish()?;
    }
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let name = name_of(&mut issues, m, "name", "policy");
    let kind = match kind {
        "TargetTrackingScaling" => {
            let target = number(&mut issues, m, "targetValue", Some(NUMBER));
            if let Some(t) = target {
                issues.check(t > 0.0, "targetValue", "More than 0");
            }
            let predefined = match m.get("predefined") {
                None | Some(Value::Null) => None,
                Some(_) => issues.one_of(m, "predefined", PREDEFINED),
            };
            let custom = custom_of(&mut issues, m);
            let disable_scale_in = boolean_or(&mut issues, m, "disableScaleIn", false);
            let warmup = count(&mut issues, m, "warmup", 3600, Some(None));
            let predefined_given = !matches!(m.get("predefined"), None | Some(Value::Null));
            let custom_given = !matches!(m.get("custom"), None | Some(Value::Null));
            if !issues.aborted() && predefined_given == custom_given {
                issues.add(
                    "predefined",
                    "Pick a predefined metric or give a custom one",
                );
            }
            PolicyKind::TargetTracking {
                target_value: target.unwrap_or_default(),
                predefined,
                custom,
                disable_scale_in,
                warmup: opt_int32(warmup),
            }
        }
        "StepScaling" => {
            let adjustment_type = issues.one_of(m, "adjustmentType", ADJUSTMENT_TYPES);
            let steps = list(
                &mut issues,
                m,
                "steps",
                None,
                &[
                    Rule::Min(1, "Add a step"),
                    Rule::Max(20, "At most 20 steps"),
                ],
                step_of,
            );
            let magnitude = magnitude(&mut issues, m);
            let warmup = count(&mut issues, m, "warmup", 3600, Some(None));
            PolicyKind::Step {
                adjustment_type: adjustment_type.unwrap_or_default(),
                steps: steps.unwrap_or_default(),
                min_adjustment_magnitude: opt_int32(magnitude),
                warmup: opt_int32(warmup),
            }
        }
        _ => {
            let adjustment_type = issues.one_of(m, "adjustmentType", ADJUSTMENT_TYPES);
            let adjustment = whole(&mut issues, m, "scalingAdjustment");
            let magnitude = magnitude(&mut issues, m);
            let cooldown = count(&mut issues, m, "cooldown", 86400, Some(None));
            PolicyKind::Simple {
                adjustment_type: adjustment_type.unwrap_or_default(),
                scaling_adjustment: int32(adjustment),
                min_adjustment_magnitude: opt_int32(magnitude),
                cooldown: opt_int32(cooldown),
            }
        }
    };
    issues.finish()?;
    Ok(PolicyInput { group, name, kind })
}

/// Days since 1970-01-01 of a civil date (Howard Hinnant's algorithm).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Milliseconds since the epoch of a time the checks accepted, as `new Date(text)` reads it.
fn millis_of(text: &str) -> Option<i64> {
    let c = ISO_PARTS.captures(text)?;
    let n = |i: usize| -> i64 { c.get(i).map_or(0, |m| m.as_str().parse().unwrap_or(0)) };
    let fraction = c.get(7).map_or(0, |m| {
        let digits: String = m.as_str().chars().chain("000".chars()).take(3).collect();
        digits.parse().unwrap_or(0)
    });
    let offset = match c.get(8).map(|m| m.as_str()) {
        Some(sign) => {
            let minutes = n(9) * 60 + n(10);
            if sign == "-" { -minutes } else { minutes }
        }
        None => 0,
    };
    let days = days_from_civil(n(1), n(2), n(3));
    let seconds = days * 86_400 + n(4) * 3600 + n(5) * 60 + n(6) - offset * 60;
    Some(seconds * 1000 + fraction)
}

fn time(issues: &mut Issues, m: &Map<String, Value>, field: &str) -> Option<String> {
    match m.get(field)? {
        Value::String(s) => {
            issues.check(ISO_TIME.is_match(s), field, TIME);
            Some(s.clone())
        }
        _ => {
            issues.fatal(field, TIME);
            None
        }
    }
}

/// `.optional()` text: None when absent.
fn opt_text(
    issues: &mut Issues,
    m: &Map<String, Value>,
    field: &str,
    rules: &[Rule],
) -> Option<String> {
    m.get(field)?;
    text(issues, m, field, true, rules)
}

pub fn scheduled(body: Option<&Value>) -> Result<ScheduledInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let name = name_of(&mut issues, m, "name", "scheduled action");
    let start = time(&mut issues, m, "startTime");
    let end = time(&mut issues, m, "endTime");
    let recurrence = opt_text(
        &mut issues,
        m,
        "recurrence",
        &[
            Rule::Min(9, "Five cron fields, such as 0 9 * * 1-5"),
            Rule::Max(255, "At most 255 characters"),
        ],
    );
    let time_zone = opt_text(
        &mut issues,
        m,
        "timeZone",
        &[
            Rule::Min(1, "Too small: expected string to have >=1 characters"),
            Rule::Max(255, "At most 255 characters"),
        ],
    );
    let min = count(&mut issues, m, "min", 1000, Some(None));
    let max = count(&mut issues, m, "max", 1000, Some(None));
    let desired = count(&mut issues, m, "desired", 1000, Some(None));
    let filled = |s: &Option<String>| s.as_deref().is_some_and(|s| !s.is_empty());
    if !issues.aborted() {
        let given = |f: &str| m.contains_key(f);
        if !given("min") && !given("max") && !given("desired") {
            issues.add("desired", "Give a minimum, a maximum or a desired capacity");
        }
        if !filled(&start) && !filled(&recurrence) {
            issues.add("startTime", "Give a start time or a recurrence");
        }
        if filled(&time_zone) && !filled(&recurrence) {
            issues.add("timeZone", "A time zone applies to a recurrence");
        }
    }
    issues.finish()?;
    Ok(ScheduledInput {
        group,
        name,
        start_time: start.as_deref().and_then(millis_of),
        end_time: end.as_deref().and_then(millis_of),
        recurrence,
        time_zone,
        min: opt_int32(min),
        max: opt_int32(max),
        desired: opt_int32(desired),
    })
}

pub fn hook(body: Option<&Value>) -> Result<HookInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let name = name_of(&mut issues, m, "name", "hook");
    let transition = issues.one_of(m, "transition", TRANSITIONS);
    let heartbeat = match m.get("heartbeatTimeout") {
        None => Some(3600),
        Some(_) => {
            let n = whole(&mut issues, m, "heartbeatTimeout");
            if let Some(n) = n {
                issues.check(n >= 30, "heartbeatTimeout", "At least 30 seconds");
                issues.check(n <= 7200, "heartbeatTimeout", "At most 7,200 seconds");
            }
            n
        }
    };
    let default_result = enum_or(&mut issues, m, "defaultResult", HOOK_RESULTS, "ABANDON");
    issues.finish()?;
    Ok(HookInput {
        group,
        name,
        transition: transition.unwrap_or_default(),
        heartbeat_timeout: int32(heartbeat),
        default_result: default_result.unwrap_or_default(),
    })
}

pub fn complete_hook(body: Option<&Value>) -> Result<CompleteHookInput, AppError> {
    let m = zod::object(body)?;
    let mut issues = Issues::default();
    let group = name_of(&mut issues, m, "group", "group");
    let hook = name_of(&mut issues, m, "hook", "hook");
    let instance = instance_id(&mut issues, m);
    let result = issues.one_of(m, "result", HOOK_RESULTS);
    issues.finish()?;
    Ok(CompleteHookInput {
        group,
        hook,
        instance_id: instance,
        result: result.unwrap_or_default(),
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields(e: AppError) -> Value {
        e.details.map(|d| d["fields"].clone()).unwrap_or_default()
    }

    #[test]
    fn checks_a_group() {
        let body = json!({ "name": " web ", "templateId": "lt-0123456789abcdef0", "subnetIds": ["subnet-0123456789abcdef0"], "min": 2, "max": 1, "desired": 3 });
        let e = group(Some(&body)).unwrap_err();
        assert_eq!(
            fields(e),
            json!({ "max": ["At least the minimum"], "desired": ["Between the minimum and the maximum"] })
        );
        let ok = json!({ "name": " web ", "templateId": "lt-0123456789abcdef0", "subnetIds": ["subnet-0123456789abcdef0"], "min": 1, "max": 3, "desired": 2.0 });
        let g = group(Some(&ok)).unwrap();
        assert_eq!(
            (
                g.name.as_str(),
                g.template_version.as_str(),
                g.health_check_grace,
                g.desired
            ),
            ("web", "$Latest", 300, 2)
        );
        let bad = json!({ "name": "a:b", "templateId": 1, "subnetIds": [], "min": 1.5, "max": -1, "desired": "2", "healthCheckType": "X" });
        assert_eq!(
            fields(group(Some(&bad)).unwrap_err()),
            json!({
                "name": ["No colons"],
                "templateId": ["Invalid input: expected string, received number"],
                "subnetIds": ["Pick at least one subnet"],
                "min": ["Enter a whole number"],
                "max": ["At least 0"],
                "desired": ["Enter a whole number"],
                "healthCheckType": ["Invalid option: expected one of \"EC2\"|\"ELB\""],
            })
        );
    }

    #[test]
    fn checks_a_policy() {
        let e = policy(Some(&json!({ "type": "Nope" }))).unwrap_err();
        assert_eq!(
            fields(e),
            json!({ "type": ["Invalid discriminator value. Expected 'TargetTrackingScaling' | 'StepScaling' | 'SimpleScaling'"] })
        );
        let both = json!({ "type": "TargetTrackingScaling", "group": "g", "name": "p", "targetValue": 0, "predefined": null });
        assert_eq!(
            fields(policy(Some(&both)).unwrap_err()),
            json!({ "targetValue": ["More than 0"], "predefined": ["Pick a predefined metric or give a custom one"] })
        );
        let step = json!({ "type": "StepScaling", "group": "g", "name": "p", "adjustmentType": "ChangeInCapacity", "steps": [{ "lower": null, "upper": null, "adjustment": 1 }, { "lower": 0, "adjustment": 1.5 }] });
        assert_eq!(
            fields(policy(Some(&step)).unwrap_err()),
            json!({ "steps": ["Give a lower or an upper bound", "Enter a number", "Enter a whole number"] })
        );
        let custom = json!({ "type": "TargetTrackingScaling", "group": "g", "name": "p", "targetValue": 10, "custom": { "namespace": "App", "name": "Backlog", "dimensions": [{ "name": "Q", "value": "q" }] } });
        let PolicyKind::TargetTracking {
            custom: Some(c), ..
        } = policy(Some(&custom)).unwrap().kind
        else {
            panic!("not a custom target");
        };
        assert_eq!((c.stat.as_str(), c.dimensions.len()), ("Average", 1));
    }

    #[test]
    fn checks_a_schedule() {
        let e = scheduled(Some(&json!({ "group": "g", "name": "s", "timeZone": "UTC", "startTime": "2026-12-08T09:00Z" }))).unwrap_err();
        assert_eq!(
            fields(e),
            json!({
                "startTime": [TIME],
                "desired": ["Give a minimum, a maximum or a desired capacity"],
                "timeZone": ["A time zone applies to a recurrence"],
            })
        );
        let ok = scheduled(Some(&json!({ "group": "g", "name": "s", "startTime": "2026-12-08T09:00:00.1239+07:00", "desired": 2 }))).unwrap();
        assert_eq!(ok.start_time, Some(1_796_695_200_123));
        assert_eq!(millis_of("1970-01-01T00:00:01Z"), Some(1000));
    }
}
