//! How an alarm decides, and whether its notifications arrive, in sentences.

use std::collections::HashSet;

use sns::domain::{Access, KeyAccess};

use super::{
    ActionKind, Alarm, AlarmAction, AlarmKind, Child, Subscription,
    rules::{compare_text, js_text, stat_text},
};

fn missing_text(treat: Option<&str>) -> &'static str {
    match treat.unwrap_or("missing") {
        "notBreaching" => {
            "A period without data counts as good (not breaching): a metric that stops reporting brings the alarm back to OK."
        }
        "breaching" => {
            "A period without data counts as bad (breaching): a metric that stops reporting puts the alarm in ALARM."
        }
        "ignore" => {
            "A period without data is ignored: the alarm keeps its state until data comes back."
        }
        _ => {
            "A period without data counts as missing: the alarm looks further back for datapoints, and goes to INSUFFICIENT_DATA when it finds none."
        }
    }
}

fn subscriber_name(s: &Subscription) -> String {
    let parts: Vec<&str> = s.endpoint.split(':').collect();
    match s.protocol.as_str() {
        "sqs" => format!("queue {}", parts.get(5).copied().unwrap_or(&s.endpoint)),
        "lambda" => format!("function {}", parts.get(6).copied().unwrap_or(&s.endpoint)),
        _ => format!("{} {}", s.protocol, s.endpoint),
    }
}

/// What happens to one subscriber's copy of the notification.
fn subscriber_text(s: &Subscription, topic: &str) -> String {
    let who = subscriber_name(s);
    let access = s.check.as_ref().and_then(|c| c.access);
    let key = s.check.as_ref().and_then(|c| c.key.as_ref());
    if s.pending {
        format!(
            "The {who} hasn't confirmed its subscription to {topic}: it gets nothing until it does."
        )
    } else if access == Some(Access::Refused) {
        let why = if s.protocol == "lambda" {
            "the function has no permission for the topic"
        } else {
            "its queue policy doesn't let the topic send"
        };
        format!("The {who} refuses messages from {topic}: {why}, so the notification is lost.")
    } else if access == Some(Access::Missing) {
        format!("The {who} subscribed to {topic} doesn't exist: the notification is lost.")
    } else if key.is_some_and(|k| k.access == KeyAccess::AwsManaged) {
        format!(
            "The {who} is encrypted with an AWS managed key: the emulator delivers, but on AWS SNS can't use that key and the notification is lost."
        )
    } else if key.is_some_and(|k| !matches!(k.access, KeyAccess::Allowed | KeyAccess::Unknown)) {
        format!("The {who} is encrypted with a key SNS can't use: the notification is lost.")
    } else if s
        .filter_policy
        .as_deref()
        .is_some_and(|p| !p.is_empty() && p != "{}")
    {
        format!(
            "The {who} has a filter policy: the alarm's message has no attributes, so a filter on attributes drops it."
        )
    } else if access == Some(Access::Allowed) {
        format!("The {who} gets the notification from topic {topic}.")
    } else {
        format!("The {who} is subscribed to topic {topic}.")
    }
}

/// Whether each SNS action's message reaches anyone; each topic once.
pub fn delivery_text(actions: &[AlarmAction]) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for action in actions {
        let Some(topic) = action.topic.as_ref() else {
            continue;
        };
        if action.kind != ActionKind::Sns || !seen.insert(action.arn.as_str()) {
            continue;
        }
        let name = &action.name;
        if !topic.exists {
            out.push(format!(
                "Topic {name} doesn't exist: the {} notification goes nowhere.",
                action.on.as_str()
            ));
            continue;
        }
        if topic.subscriptions.is_empty() {
            out.push(format!(
                "Topic {name} has no subscriptions: nobody gets the notification."
            ));
            continue;
        }
        out.extend(topic.subscriptions.iter().map(|s| subscriber_text(s, name)));
    }
    if out.iter().any(|line| line.contains("is lost")) {
        out.push(
            "The history's \"Successfully executed action\" means SNS took the message, not that every subscriber got it."
                .to_owned(),
        );
    }
    out
}

/// How the alarm decides, then who its actions reach.
pub fn explain_of(a: &Alarm, actions: &[AlarmAction], children: &[Child]) -> Vec<String> {
    let mut out = Vec::new();
    let comparison = a.comparison.as_deref().filter(|c| !c.is_empty());
    if a.kind == AlarmKind::Composite {
        out.push(format!(
            "The alarm is in ALARM while its rule is true: {}.",
            a.rule.as_deref().unwrap_or_default()
        ));
        for c in children {
            out.push(match c.state {
                Some(s) => format!("{} is in {}.", c.name, s.as_str()),
                None => format!(
                    "{} doesn't exist: the rule treats it as never in any state.",
                    c.name
                ),
            });
        }
    } else if let (Some(m), Some(op), Some(threshold)) = (&a.metric, comparison, a.threshold) {
        let n = a.evaluation_periods.unwrap_or(1);
        let d = a.datapoints_to_alarm.unwrap_or(n);
        let rule = format!(
            "the {} of {} is {} {}",
            stat_text(&m.stat),
            m.name,
            compare_text(op).unwrap_or(op),
            js_text(threshold)
        );
        out.push(if n == 1 {
            format!(
                "The alarm goes to ALARM when {rule} over one period of {} s, and back to OK when it isn't.",
                m.period
            )
        } else if d == 1 {
            format!(
                "The alarm goes to ALARM when {rule} in any of the last {n} periods of {} s, and back to OK when it is in none.",
                m.period
            )
        } else {
            format!(
                "The alarm goes to ALARM when {rule} in {d} of the last {n} periods of {} s, and back to OK when fewer than {d} are.",
                m.period
            )
        });
        out.push(missing_text(a.treat_missing.as_deref()).to_owned());
    } else {
        out.push("The alarm watches metric math: the console doesn't draw its window.".to_owned());
        out.push(missing_text(a.treat_missing.as_deref()).to_owned());
    }
    if !a.actions_enabled {
        out.push("Actions are disabled: a change of state notifies no one.".to_owned());
    } else if a.alarm_actions.is_empty() {
        out.push("No action runs when the alarm goes to ALARM.".to_owned());
    }
    if a.actions_enabled {
        out.extend(delivery_text(actions));
    }
    out
}

#[cfg(test)]
mod tests {
    use sns::domain::{DeliveryCheck, QueueKey};

    use super::*;
    use crate::domain::{ActionTopic, AlarmMetric, AlarmState};

    fn alarm() -> Alarm {
        Alarm {
            name: "a".into(),
            arn: "arn".into(),
            kind: AlarmKind::Metric,
            state: AlarmState::Ok,
            reason: String::new(),
            updated_at: None,
            metric: Some(AlarmMetric {
                namespace: "N".into(),
                name: "Errors".into(),
                dimensions: vec![],
                stat: "Sum".into(),
                period: 60,
            }),
            comparison: Some("GreaterThanThreshold".into()),
            threshold: Some(1.5),
            evaluation_periods: Some(3),
            datapoints_to_alarm: Some(2),
            treat_missing: Some("breaching".into()),
            rule: None,
            actions_enabled: true,
            alarm_actions: vec![],
            ok_actions: vec![],
            insufficient_actions: vec![],
        }
    }

    fn queue(name: &str, access: Option<Access>, key: Option<KeyAccess>) -> Subscription {
        Subscription {
            arn: Some("s".into()),
            protocol: "sqs".into(),
            endpoint: format!("arn:aws:sqs:us-east-1:000000000000:{name}"),
            pending: false,
            raw: false,
            filter_policy: None,
            filter_policy_scope: "MessageAttributes".into(),
            dead_letter_queue_arn: None,
            check: Some(DeliveryCheck {
                access,
                key: key.map(|access| QueueKey {
                    id: "k".into(),
                    arn: None,
                    access,
                }),
                dead_letter_access: None,
            }),
        }
    }

    fn sns(topic: Option<Vec<Subscription>>) -> AlarmAction {
        AlarmAction {
            arn: "arn:aws:sns:us-east-1:000000000000:t".into(),
            on: AlarmState::Alarm,
            kind: ActionKind::Sns,
            name: "t".into(),
            topic: Some(ActionTopic {
                exists: topic.is_some(),
                subscriptions: topic.unwrap_or_default(),
            }),
        }
    }

    #[test]
    fn explains_a_metric_alarm() {
        let lines = explain_of(&alarm(), &[], &[]);
        assert_eq!(
            lines,
            [
                "The alarm goes to ALARM when the sum of Errors is greater than 1.5 in 2 of the last 3 periods of 60 s, and back to OK when fewer than 2 are.",
                "A period without data counts as bad (breaching): a metric that stops reporting puts the alarm in ALARM.",
                "No action runs when the alarm goes to ALARM.",
            ]
        );
        let mut off = alarm();
        off.actions_enabled = false;
        off.evaluation_periods = Some(1);
        off.metric = None;
        let mut any = alarm();
        any.datapoints_to_alarm = Some(1);
        assert_eq!(
            explain_of(&any, &[], &[])[0],
            "The alarm goes to ALARM when the sum of Errors is greater than 1.5 in any of the last 3 periods of 60 s, and back to OK when it is in none."
        );
        let lines = explain_of(&off, &[sns(None)], &[]);
        assert_eq!(
            lines[0],
            "The alarm watches metric math: the console doesn't draw its window."
        );
        assert_eq!(
            lines[2],
            "Actions are disabled: a change of state notifies no one."
        );
        assert_eq!(lines.len(), 3);
    }

    #[test]
    fn explains_a_composite_alarm() {
        let mut a = alarm();
        a.kind = AlarmKind::Composite;
        a.rule = Some("ALARM(x)".into());
        a.alarm_actions = vec!["arn".into()];
        let children = [
            Child {
                name: "x".into(),
                state: Some(AlarmState::Alarm),
            },
            Child {
                name: "y".into(),
                state: None,
            },
        ];
        assert_eq!(
            explain_of(&a, &[], &children),
            [
                "The alarm is in ALARM while its rule is true: ALARM(x).",
                "x is in ALARM.",
                "y doesn't exist: the rule treats it as never in any state.",
            ]
        );
    }

    #[test]
    fn follows_each_notification() {
        assert_eq!(
            delivery_text(&[sns(None), sns(Some(vec![]))]),
            ["Topic t doesn't exist: the ALARM notification goes nowhere."]
        );
        let subs = vec![
            queue("ok", Some(Access::Allowed), None),
            queue("closed", Some(Access::Refused), None),
            queue(
                "managed",
                Some(Access::Allowed),
                Some(KeyAccess::AwsManaged),
            ),
            queue("unread", Some(Access::Unknown), Some(KeyAccess::Unknown)),
        ];
        assert_eq!(
            delivery_text(&[sns(Some(subs))]),
            [
                "The queue ok gets the notification from topic t.",
                "The queue closed refuses messages from t: its queue policy doesn't let the topic send, so the notification is lost.",
                "The queue managed is encrypted with an AWS managed key: the emulator delivers, but on AWS SNS can't use that key and the notification is lost.",
                "The queue unread is subscribed to topic t.",
                "The history's \"Successfully executed action\" means SNS took the message, not that every subscriber got it.",
            ]
        );
    }
}
