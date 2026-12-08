//! What started an activity, read from AWS's cause sentence, as `triggerOf` and `triggerText` in
//! `web/src/server/autoscaling/groups.ts`.

use std::{cmp::Ordering, sync::LazyLock};

use regex::Regex;

use super::{Activity, ActivityRecord, Trigger, TriggerKind};

/// JavaScript's `\s`.
const JS_SPACE: &str = r"[\t\n\x0B\x0C\r \u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]";
/// JavaScript's `.`: anything but a line terminator.
const JS_DOT: &str = r"[^\n\r\u{2028}\u{2029}]";

fn re(pattern: &str) -> Regex {
    let pattern = pattern
        .replace(r"\s", JS_SPACE)
        .replace("(.", &format!("({JS_DOT}"));
    Regex::new(&pattern).expect("a valid pattern")
}

static CHANGE: LazyLock<Regex> =
    LazyLock::new(|| re(r"changing the desired capacity from ([0-9]+) to ([0-9]+)"));
static ALARM: LazyLock<Regex> = LazyLock::new(|| {
    re(r"a monitor alarm (.+?) in state [A-Za-z0-9_]+ triggered policy (.+?)(?: changing|\.\s|\.$)")
});
static POLICY: LazyLock<Regex> =
    LazyLock::new(|| re(r"a user request executed policy (.+?)(?: changing|\.\s|\.$)"));
static SCHEDULE: LazyLock<Regex> =
    LazyLock::new(|| re(r"a scheduled action (.+?) update of AutoScalingGroup"));
static CREATE: LazyLock<Regex> =
    LazyLock::new(|| re(r"a user request created an AutoScalingGroup"));
static REFRESH: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)instance refresh"));
static STANDBY: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)standby"));
static MOVED: LazyLock<Regex> = LazyLock::new(|| {
    re(
        r"was moved (?:out of|to) standby[^.]*?(?:increasing|shrinking) the capacity from ([0-9]+) to ([0-9]+)",
    )
});
static HEALTH: LazyLock<Regex> = LazyLock::new(|| re(r"(?i)unhealthy|health-check|health check"));
static USER: LazyLock<Regex> = LazyLock::new(|| re(r"a user request"));

/// JavaScript's `<` on strings: UTF-16 code units.
pub fn js_cmp(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// JavaScript's white space, as `trim()` and `\s` see it.
fn js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

/// `.replace(/\s+/g, " ").trim()`.
pub fn collapse(text: &str) -> String {
    text.split(js_space)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

/// `Number(digits)`.
fn int(text: Option<regex::Match>) -> Option<i64> {
    text.map(|m| m.as_str().parse().unwrap_or(i64::MAX))
}

fn named(m: Option<regex::Match>) -> Option<String> {
    m.map(|m| m.as_str().to_owned())
}

pub fn trigger_of(cause: &str) -> Trigger {
    let change = CHANGE.captures(cause);
    let base = Trigger {
        kind: TriggerKind::Other,
        alarm: None,
        policy: None,
        schedule: None,
        from: int(change.as_ref().and_then(|c| c.get(1))),
        to: int(change.as_ref().and_then(|c| c.get(2))),
    };
    if let Some(c) = ALARM.captures(cause) {
        return Trigger {
            kind: TriggerKind::Alarm,
            alarm: named(c.get(1)),
            policy: named(c.get(2)),
            ..base
        };
    }
    if let Some(c) = POLICY.captures(cause) {
        return Trigger {
            kind: TriggerKind::Policy,
            policy: named(c.get(1)),
            ..base
        };
    }
    if let Some(c) = SCHEDULE.captures(cause) {
        return Trigger {
            kind: TriggerKind::Schedule,
            schedule: named(c.get(1)),
            ..base
        };
    }
    let kind = if CREATE.is_match(cause) {
        TriggerKind::Create
    } else if REFRESH.is_match(cause) {
        TriggerKind::Refresh
    } else if STANDBY.is_match(cause) {
        // Moving in or out of standby can change the desired capacity.
        let moved = MOVED.captures(cause);
        return Trigger {
            kind: TriggerKind::Standby,
            from: base
                .from
                .or_else(|| int(moved.as_ref().and_then(|c| c.get(1)))),
            to: base
                .to
                .or_else(|| int(moved.as_ref().and_then(|c| c.get(2)))),
            ..base
        };
    } else if HEALTH.is_match(cause) {
        TriggerKind::Health
    } else if USER.is_match(cause) {
        TriggerKind::User
    } else {
        TriggerKind::Other
    };
    Trigger { kind, ..base }
}

/// One activity's cause, as a short sentence.
pub fn trigger_text(t: &Trigger) -> String {
    let change = match (t.from, t.to) {
        (Some(from), Some(to)) => format!(" ({from} → {to})"),
        _ => String::new(),
    };
    let name = |n: &Option<String>| n.clone().unwrap_or_else(|| "null".to_owned());
    match t.kind {
        TriggerKind::Alarm => format!(
            "alarm {} ran policy {}{change}",
            name(&t.alarm),
            name(&t.policy)
        ),
        TriggerKind::Policy => format!("a user ran policy {}{change}", name(&t.policy)),
        TriggerKind::Schedule => format!("scheduled action {} ran{change}", name(&t.schedule)),
        TriggerKind::Create => format!("the group was created{change}"),
        TriggerKind::User => format!("a user set the capacity{change}"),
        TriggerKind::Health => "an unhealthy instance was replaced".to_owned(),
        TriggerKind::Standby => format!("an instance moved to or from standby{change}"),
        TriggerKind::Refresh => "an instance refresh replaced an instance".to_owned(),
        TriggerKind::Other => "another cause".to_owned(),
    }
}

impl From<ActivityRecord> for Activity {
    fn from(a: ActivityRecord) -> Self {
        Activity {
            trigger: trigger_of(&a.cause),
            cause: collapse(&a.cause),
            id: a.id,
            status: a.status,
            description: a.description,
            message: a.message,
            progress: a.progress,
            started_at: a.started_at,
            ended_at: a.ended_at,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(kind: TriggerKind) -> Trigger {
        Trigger {
            kind,
            alarm: None,
            policy: None,
            schedule: None,
            from: None,
            to: None,
        }
    }

    #[test]
    fn reads_an_alarm() {
        let cause = "At 2026-12-07T09:00:00Z a monitor alarm p22-backlog-high in state ALARM triggered policy p22-step-out changing the desired capacity from 1 to 3.  At 2026-12-07T09:00:01Z an instance was started.";
        let got = trigger_of(cause);
        assert_eq!(
            got,
            Trigger {
                alarm: Some("p22-backlog-high".into()),
                policy: Some("p22-step-out".into()),
                from: Some(1),
                to: Some(3),
                ..t(TriggerKind::Alarm)
            }
        );
        assert_eq!(
            trigger_text(&got),
            "alarm p22-backlog-high ran policy p22-step-out (1 → 3)"
        );
    }

    #[test]
    fn reads_a_policy_a_schedule_and_a_user() {
        let p = trigger_of("At X a user request executed policy add.one.");
        assert_eq!(
            (p.kind, p.policy.as_deref()),
            (TriggerKind::Policy, Some("add.one"))
        );
        let s = trigger_of(
            "At X a scheduled action p22-once update of AutoScalingGroup constraints to min: 1, max: 4, desired: 3 changing the desired capacity from 1 to 3.",
        );
        assert_eq!(
            (s.kind, s.schedule.as_deref(), s.from, s.to),
            (TriggerKind::Schedule, Some("p22-once"), Some(1), Some(3))
        );
        assert_eq!(trigger_text(&s), "scheduled action p22-once ran (1 → 3)");
        let u = trigger_of(
            "At X a user request explicitly set group desired capacity changing the desired capacity from 3 to 2.",
        );
        assert_eq!(
            (u.kind, u.from, u.to),
            (TriggerKind::User, Some(3), Some(2))
        );
        assert_eq!(
            trigger_of("At X a user request created an AutoScalingGroup changing the desired capacity from 0 to 2.").kind,
            TriggerKind::Create
        );
    }

    #[test]
    fn reads_standby_health_and_refresh() {
        let s = trigger_of(
            "At X instance i-1 was moved out of standby in response to a user request, increasing the capacity from 3 to 4.",
        );
        assert_eq!(
            (s.kind, s.from, s.to),
            (TriggerKind::Standby, Some(3), Some(4))
        );
        assert_eq!(
            trigger_text(&s),
            "an instance moved to or from standby (3 → 4)"
        );
        let plain =
            trigger_of("At X a user request explicitly moved an instance of the group to Standby.");
        assert_eq!((plain.kind, plain.from), (TriggerKind::Standby, None));
        assert_eq!(trigger_text(&plain), "an instance moved to or from standby");
        assert_eq!(
            trigger_of("an instance was taken out of service in response to an EC2 health check")
                .kind,
            TriggerKind::Health
        );
        assert_eq!(
            trigger_of("At X an Instance Refresh replaced it").kind,
            TriggerKind::Refresh
        );
        assert_eq!(trigger_of("something else").kind, TriggerKind::Other);
        assert_eq!(trigger_text(&t(TriggerKind::Other)), "another cause");
    }

    #[test]
    fn collapses_and_orders_as_javascript() {
        assert_eq!(collapse("  a \n\t b\u{a0}c  "), "a b c");
        assert_eq!(js_cmp("B", "a"), Ordering::Less);
        assert_eq!(js_cmp("\u{ff61}", "😀"), Ordering::Greater);
    }
}
