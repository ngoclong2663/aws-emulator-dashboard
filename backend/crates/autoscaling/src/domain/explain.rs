//! Why a group has its capacity and what will change it, word for word as `explainGroup`
//! (`web/src/server/autoscaling/groups.ts`) and `explainPolicy` (`policies.ts`).

use cloudwatch::domain::{
    Alarm, AlarmKind, AlarmState,
    rules::{compare_symbol, condition_text, dimensions_text, js_text, state_text},
};

use super::{GroupDetails, Policy, TargetTracking, trigger::js_cmp, trigger::trigger_text};

fn plural(n: usize, one: &str, many: Option<&str>) -> String {
    if n == 1 {
        format!("{n} {one}")
    } else {
        match many {
            Some(m) => format!("{n} {m}"),
            None => format!("{n} {one}s"),
        }
    }
}

fn process_text(p: &str) -> String {
    match p {
        "Launch" => {
            "Launch is suspended: the group launches nothing, even below its desired capacity."
        }
        "Terminate" => {
            "Terminate is suspended: the group terminates nothing, even above its desired capacity."
        }
        "AlarmNotification" => {
            "AlarmNotification is suspended: alarms don't run the group's policies."
        }
        "ScheduledActions" => "ScheduledActions is suspended: scheduled actions don't run.",
        "ReplaceUnhealthy" => "ReplaceUnhealthy is suspended: unhealthy instances aren't replaced.",
        "HealthCheck" => "HealthCheck is suspended: the group doesn't check its instances' health.",
        "AZRebalance" => "AZRebalance is suspended: the group doesn't even out its zones.",
        "AddToLoadBalancer" => {
            "AddToLoadBalancer is suspended: new instances aren't registered in the target groups."
        }
        "InstanceRefresh" => "InstanceRefresh is suspended: an instance refresh doesn't go on.",
        other => return format!("{other} is suspended."),
    }
    .to_owned()
}

const WAITING: [(&str, &str); 2] = [
    ("Pending:Wait", "autoscaling:EC2_INSTANCE_LAUNCHING"),
    ("Terminating:Wait", "autoscaling:EC2_INSTANCE_TERMINATING"),
];
const REFRESHING: [&str; 4] = ["Pending", "InProgress", "Cancelling", "Baking"];

/// Why the group has its capacity, and what holds it. `d.explain` is ignored.
pub fn explain_group(d: &GroupDetails) -> Vec<String> {
    let g = &d.group;
    let mut out = Vec::new();
    out.push(if g.desired == g.max && g.max > g.min {
        format!(
            "Desired capacity {}, at the maximum: no policy can add an instance until the maximum goes up.",
            g.desired
        )
    } else if g.desired == g.min && g.max > g.min {
        format!(
            "Desired capacity {}, at the minimum: no policy can remove an instance until the minimum goes down.",
            g.desired
        )
    } else {
        format!(
            "Desired capacity {}, between the minimum {} and the maximum {}.",
            g.desired, g.min, g.max
        )
    });
    let in_service = g
        .instances
        .iter()
        .filter(|i| i.lifecycle == "InService")
        .count();
    // Lifecycle states other than InService, in the order first seen, with their counts.
    let mut others: Vec<(String, usize)> = Vec::new();
    for i in g.instances.iter().filter(|i| i.lifecycle != "InService") {
        match others.iter_mut().find(|(s, _)| *s == i.lifecycle) {
            Some((_, n)) => *n += 1,
            None => others.push((i.lifecycle.clone(), 1)),
        }
    }
    let mut rest = others.clone();
    rest.sort_by(|a, b| js_cmp(&a.0, &b.0));
    let rest: Vec<String> = rest.iter().map(|(s, n)| format!("{n} {s}")).collect();
    out.push(format!(
        "{} in service{}.",
        plural(in_service, "instance", None),
        if rest.is_empty() {
            String::new()
        } else {
            format!("; {}", rest.join(", "))
        }
    ));
    for (state, transition) in WAITING {
        let n = others
            .iter()
            .find(|(s, _)| s == state)
            .map_or(0, |(_, n)| *n);
        if n == 0 {
            continue;
        }
        let hooks: Vec<_> = d
            .hooks
            .iter()
            .filter(|h| h.transition == transition)
            .collect();
        let names = hooks
            .iter()
            .map(|h| h.name.as_str())
            .collect::<Vec<_>>()
            .join(", ");
        let names = if names.is_empty() {
            "a lifecycle hook".to_owned()
        } else {
            names
        };
        let timeout = match hooks.as_slice() {
            [h] => format!(
                ", or {} applies after {} s",
                h.default_result, h.heartbeat_timeout
            ),
            _ => String::new(),
        };
        out.push(format!(
            "{} for {names}: complete the lifecycle action{timeout}.",
            plural(n, "instance waits", Some("instances wait"))
        ));
    }
    if g.instances.iter().any(|i| i.health == "Unhealthy") {
        out.push(
            "An unhealthy instance is being replaced: the group terminates it and launches another."
                .to_owned(),
        );
    }
    out.extend(g.suspended.iter().map(|p| process_text(p)));
    if let Some(r) = d
        .refreshes
        .iter()
        .find(|r| REFRESHING.contains(&r.status.as_str()))
    {
        out.push(format!(
            "An instance refresh is replacing the instances: {}% done, {} to go.",
            r.percent,
            plural_i(r.to_update, "instance")
        ));
    }
    let last = d
        .activities
        .iter()
        .find(|a| matches!((a.trigger.from, a.trigger.to), (Some(f), Some(t)) if f != t));
    if let Some(a) = last {
        out.push(format!(
            "The last change of capacity: {}.",
            trigger_text(&a.trigger)
        ));
    }
    if d.policies.is_empty() && d.scheduled.is_empty() {
        out.push(
            "Nothing changes the capacity on its own: the group has no scaling policy and no scheduled action."
                .to_owned(),
        );
    }
    out
}

/// An alarm's condition as a policy shows it: "Metric math > 5" for a metric alarm on metric math,
/// CloudWatch's condition otherwise.
pub fn alarm_condition(a: &Alarm) -> String {
    if a.kind != AlarmKind::Metric || a.metric.is_some() {
        return condition_text(a);
    }
    let comparison = a.comparison.as_deref();
    let symbol = comparison
        .and_then(compare_symbol)
        .or(comparison)
        .unwrap_or("null");
    let threshold = a.threshold.map_or_else(|| "null".to_owned(), js_text);
    format!("Metric math {symbol} {threshold}")
}

fn plural_i(n: i32, one: &str) -> String {
    if n == 1 {
        format!("{n} {one}")
    } else {
        format!("{n} {one}s")
    }
}

fn predefined_text(p: &str) -> &str {
    match p {
        "ASGAverageCPUUtilization" => "the group's average CPU utilization",
        "ASGAverageNetworkIn" => "the group's average network in",
        "ASGAverageNetworkOut" => "the group's average network out",
        "ALBRequestCountPerTarget" => "requests per target",
        other => other,
    }
}

/// What a target tracking policy keeps at its value.
pub fn target_metric_text(t: &TargetTracking) -> String {
    if let Some(p) = &t.predefined {
        return predefined_text(p).to_owned();
    }
    if let Some(c) = &t.custom {
        return format!(
            "the {} of {} {}",
            c.stat.to_lowercase(),
            c.namespace,
            c.name
        );
    }
    "a metric math expression".to_owned()
}

/// What will make a policy act, and what the emulator does differently. `p.explain` is ignored;
/// `alarms` are all the alarms, `suspended` and `default_cooldown` the group's.
pub fn explain_policy(
    p: &Policy,
    suspended: &[String],
    default_cooldown: i32,
    alarms: &[Alarm],
) -> Vec<String> {
    let mut out = Vec::new();
    let t = p.target.as_ref();
    if let Some(t) = t {
        out.push(format!(
            "Keeps {} at {}: CloudWatch alarms add instances above it{}.",
            target_metric_text(t),
            js_text(t.value),
            if t.disable_scale_in {
                ""
            } else {
                " and remove them below it"
            }
        ));
        if t.disable_scale_in {
            out.push("Scale in is disabled: the policy only adds instances.".to_owned());
        }
        if p.alarms.is_empty() {
            out.push(if t.math {
                "It has no alarm: the emulator makes none for target tracking on metric math, so the policy never scales here (AWS makes two). To scale on metric math here, use an alarm with metric math and a step policy."
            } else {
                "It has no alarm, so nothing runs it."
            }.to_owned());
        } else if p.alarms.iter().all(|a| a.has_data == Some(false)) {
            out.push(if t.predefined.as_deref() == Some("ASGAverageCPUUtilization") {
                "Its alarms have no data: the emulator publishes CPUUtilization per instance, never for the group, so they stay Insufficient data and the policy never scales here. Try target tracking on a custom metric instead."
            } else {
                "Its alarms have no data: CloudWatch has no such metric for the group, so they stay Insufficient data and the policy doesn't act until something publishes it."
            }.to_owned());
        }
    } else if p.kind == "StepScaling" || p.kind == "SimpleScaling" {
        if p.alarms.is_empty() {
            out.push("No alarm runs it: it changes the group only when you run it.".to_owned());
        }
        if p.kind == "StepScaling" && !p.alarms.is_empty() {
            out.push("A step policy picks its step from how far the alarm's metric is past the threshold. An alarm state set by hand carries no value, so it doesn't change the group: to try the policy, run it with a metric value.".to_owned());
        }
        if p.kind == "SimpleScaling" {
            out.push(format!(
                "After it runs, it waits {} s (its cooldown) before it can run again.",
                p.cooldown.unwrap_or(default_cooldown)
            ));
        }
    }
    for a in &p.alarms {
        let alarm = alarms.iter().find(|x| x.name == a.name);
        let metric = alarm.and_then(|x| x.metric.as_ref());
        if !a.actions_enabled {
            out.push(format!(
                "{} has its actions disabled: it doesn't run the policy.",
                a.name
            ));
        } else if let (None, Some(false), Some(m)) = (t, a.has_data, metric) {
            let dims = if m.dimensions.is_empty() {
                String::new()
            } else {
                format!(" for {}", dimensions_text(&m.dimensions))
            };
            out.push(format!(
                "{} has no data: CloudWatch has no {} {}{dims}, so it stays {} until something publishes it.",
                a.name,
                m.namespace,
                m.name,
                state_text(a.state)
            ));
        }
        if a.actions_enabled && a.state == AlarmState::Alarm && a.on == AlarmState::Alarm {
            out.push(format!("{} is in alarm. AWS runs the policy again every minute while an alarm stays in alarm; the emulator runs it once per change of state, so the group takes no further step until the alarm goes back to OK and crosses again.", a.name));
        }
    }
    if !p.alarms.is_empty() && suspended.iter().any(|s| s == "AlarmNotification") {
        out.push(
            "AlarmNotification is suspended for the group: no alarm runs this policy.".to_owned(),
        );
    }
    if !p.enabled {
        out.push("The policy is disabled.".to_owned());
    }
    out
}

#[cfg(test)]
mod tests {
    use cloudwatch::domain::{AlarmMetric, Dimension};

    use super::*;
    use crate::domain::{
        Activity, Group, GroupInstance, Hook, PolicyAlarm, Refresh, Trigger, TriggerKind,
    };

    fn instance(lifecycle: &str, health: &str) -> GroupInstance {
        GroupInstance {
            id: "i-1".into(),
            zone: "us-east-1a".into(),
            lifecycle: lifecycle.into(),
            health: health.into(),
            kind: None,
            template_version: None,
            protected_from_scale_in: false,
        }
    }

    fn details(min: i32, desired: i32, max: i32) -> GroupDetails {
        GroupDetails {
            group: Group {
                name: "g".into(),
                arn: String::new(),
                min,
                desired,
                max,
                instances: vec![],
                health_check_type: "EC2".into(),
                health_check_grace: 300,
                default_cooldown: 300,
                template: None,
                zones: vec![],
                subnet_ids: vec![],
                target_group_arns: vec![],
                suspended: vec![],
                metrics_enabled: false,
                status: None,
                created_at: None,
                tags: vec![],
            },
            vpc_id: None,
            policies: vec![],
            scheduled: vec![],
            hooks: vec![],
            warm_pool: None,
            refreshes: vec![],
            activities: vec![],
            explain: vec![],
        }
    }

    #[test]
    fn explains_an_idle_group() {
        assert_eq!(
            explain_group(&details(1, 2, 4)),
            [
                "Desired capacity 2, between the minimum 1 and the maximum 4.",
                "0 instances in service.",
                "Nothing changes the capacity on its own: the group has no scaling policy and no scheduled action.",
            ]
        );
        assert!(explain_group(&details(1, 4, 4))[0].contains("at the maximum"));
        assert!(explain_group(&details(1, 1, 4))[0].contains("at the minimum"));
        assert!(explain_group(&details(2, 2, 2))[0].contains("between"));
    }

    #[test]
    fn explains_what_holds_a_group() {
        let mut d = details(1, 3, 5);
        d.group.instances = vec![
            instance("InService", "Healthy"),
            instance("Standby", "Healthy"),
            instance("Pending:Wait", "Healthy"),
            instance("Pending:Wait", "Unhealthy"),
        ];
        d.group.suspended = vec!["Launch".into(), "Odd".into()];
        d.hooks = vec![Hook {
            name: "hold".into(),
            transition: "autoscaling:EC2_INSTANCE_LAUNCHING".into(),
            heartbeat_timeout: 60,
            global_timeout: 6000,
            default_result: "CONTINUE".into(),
            notification_target: None,
            role_arn: None,
        }];
        d.refreshes = vec![Refresh {
            id: "r".into(),
            status: "InProgress".into(),
            percent: 33,
            to_update: 1,
            reason: None,
            started_at: None,
            ended_at: None,
            min_healthy: None,
            warmup: None,
        }];
        let trigger = |from, to| Trigger {
            kind: TriggerKind::User,
            alarm: None,
            policy: None,
            schedule: None,
            from,
            to,
        };
        let activity = |t| Activity {
            id: "a".into(),
            status: "Successful".into(),
            description: String::new(),
            cause: String::new(),
            message: None,
            progress: None,
            started_at: None,
            ended_at: None,
            trigger: t,
        };
        d.activities = vec![
            activity(trigger(Some(2), Some(2))),
            activity(trigger(Some(2), Some(3))),
        ];
        assert_eq!(
            explain_group(&d),
            [
                "Desired capacity 3, between the minimum 1 and the maximum 5.",
                "1 instance in service; 2 Pending:Wait, 1 Standby.",
                "2 instances wait for hold: complete the lifecycle action, or CONTINUE applies after 60 s.",
                "An unhealthy instance is being replaced: the group terminates it and launches another.",
                "Launch is suspended: the group launches nothing, even below its desired capacity.",
                "Odd is suspended.",
                "An instance refresh is replacing the instances: 33% done, 1 instance to go.",
                "The last change of capacity: a user set the capacity (2 → 3).",
                "Nothing changes the capacity on its own: the group has no scaling policy and no scheduled action.",
            ]
        );
    }

    fn policy(kind: &str) -> Policy {
        Policy {
            name: "p".into(),
            arn: "arn:p".into(),
            kind: kind.into(),
            adjustment_type: None,
            scaling_adjustment: None,
            min_adjustment_magnitude: None,
            cooldown: None,
            warmup: None,
            steps: vec![],
            target: None,
            enabled: true,
            alarms: vec![],
            explain: vec![],
        }
    }

    fn policy_alarm(name: &str, state: AlarmState, has_data: Option<bool>) -> PolicyAlarm {
        PolicyAlarm {
            name: name.into(),
            state,
            on: AlarmState::Alarm,
            condition: String::new(),
            threshold: Some(5.0),
            updated_at: None,
            actions_enabled: true,
            has_data,
        }
    }

    fn alarm(name: &str) -> Alarm {
        Alarm {
            name: name.into(),
            arn: String::new(),
            kind: AlarmKind::Metric,
            state: AlarmState::InsufficientData,
            reason: String::new(),
            updated_at: None,
            metric: Some(AlarmMetric {
                namespace: "App".into(),
                name: "Backlog".into(),
                dimensions: vec![Dimension {
                    name: "Env".into(),
                    value: "prod".into(),
                }],
                stat: "Maximum".into(),
                period: 60,
            }),
            comparison: None,
            threshold: None,
            evaluation_periods: None,
            datapoints_to_alarm: None,
            treat_missing: None,
            rule: None,
            actions_enabled: true,
            alarm_actions: vec![],
            ok_actions: vec![],
            insufficient_actions: vec![],
        }
    }

    #[test]
    fn writes_a_math_condition() {
        let mut a = alarm("math");
        assert_eq!(
            alarm_condition(&a),
            "Maximum of Backlog null null for 1 of 1 period of 1 min"
        );
        a.metric = None;
        a.comparison = Some("GreaterThanThreshold".into());
        a.threshold = Some(5.0);
        assert_eq!(alarm_condition(&a), "Metric math > 5");
        a.threshold = Some(0.5);
        a.comparison = None;
        assert_eq!(alarm_condition(&a), "Metric math null 0.5");
        a.kind = AlarmKind::Composite;
        a.rule = Some("ALARM(x)".into());
        assert_eq!(alarm_condition(&a), "ALARM(x)");
    }

    #[test]
    fn explains_step_and_simple_policies() {
        let mut simple = policy("SimpleScaling");
        simple.enabled = false;
        assert_eq!(
            explain_policy(&simple, &[], 300, &[]),
            [
                "No alarm runs it: it changes the group only when you run it.",
                "After it runs, it waits 300 s (its cooldown) before it can run again.",
                "The policy is disabled.",
            ]
        );
        let mut step = policy("StepScaling");
        step.alarms = vec![
            policy_alarm("high", AlarmState::InsufficientData, Some(false)),
            policy_alarm("hot", AlarmState::Alarm, Some(true)),
        ];
        let got = explain_policy(
            &step,
            &["AlarmNotification".into()],
            300,
            &[alarm("high"), alarm("hot")],
        );
        assert_eq!(got.len(), 4);
        assert!(got[0].starts_with("A step policy picks its step"));
        assert_eq!(
            got[1],
            "high has no data: CloudWatch has no App Backlog for Env=prod, so it stays Insufficient data until something publishes it."
        );
        assert!(got[2].starts_with("hot is in alarm. AWS runs the policy again"));
        assert_eq!(
            got[3],
            "AlarmNotification is suspended for the group: no alarm runs this policy."
        );
    }

    #[test]
    fn explains_target_tracking() {
        let mut p = policy("TargetTrackingScaling");
        p.target = Some(TargetTracking {
            value: 50.0,
            predefined: Some("ASGAverageCPUUtilization".into()),
            custom: None,
            math: false,
            disable_scale_in: true,
        });
        p.alarms = vec![policy_alarm(
            "TargetTracking-high",
            AlarmState::InsufficientData,
            Some(false),
        )];
        let got = explain_policy(&p, &[], 300, &[]);
        assert_eq!(
            got[0],
            "Keeps the group's average CPU utilization at 50: CloudWatch alarms add instances above it."
        );
        assert_eq!(
            got[1],
            "Scale in is disabled: the policy only adds instances."
        );
        assert!(got[2].contains("publishes CPUUtilization per instance"));
        p.alarms.clear();
        p.target = Some(TargetTracking {
            value: 2.5,
            predefined: None,
            custom: None,
            math: true,
            disable_scale_in: false,
        });
        let got = explain_policy(&p, &[], 300, &[]);
        assert_eq!(
            got[0],
            "Keeps a metric math expression at 2.5: CloudWatch alarms add instances above it and remove them below it."
        );
        assert!(got[1].starts_with("It has no alarm: the emulator makes none"));
    }
}
