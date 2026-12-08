use std::collections::HashMap;

use cloudwatch::domain::{Alarm, AlarmState};
use futures::future::try_join_all;

use super::AutoScalingUseCases;
use crate::{
    domain::{
        Group, Policy, PolicyAlarm, PolicyRecord,
        explain::{alarm_condition, explain_policy},
        trigger::js_cmp,
    },
    error::AutoScalingError,
};

/// The state whose actions name the policy: alarm actions first, then OK, then insufficient data.
fn on_state(a: &Alarm, arn: &str) -> Option<AlarmState> {
    let has = |list: &[String]| list.iter().any(|x| x == arn);
    if has(&a.alarm_actions) {
        Some(AlarmState::Alarm)
    } else if has(&a.ok_actions) {
        Some(AlarmState::Ok)
    } else if has(&a.insufficient_actions) {
        Some(AlarmState::InsufficientData)
    } else {
        None
    }
}

/// The alarms that run a policy: those DescribePolicies names, and those whose actions name its ARN.
fn linked<'a>(p: &PolicyRecord, alarms: &'a [Alarm]) -> Vec<&'a Alarm> {
    alarms
        .iter()
        .filter(|a| p.alarm_names.contains(&a.name) || on_state(a, &p.arn).is_some())
        .collect()
}

impl AutoScalingUseCases {
    /// The group's policies, each with the alarms whose actions name it, by name.
    pub(super) async fn policies_of(&self, group: &Group) -> Result<Vec<Policy>, AutoScalingError> {
        let raw = self.store.policies(&group.name).await?;
        if raw.is_empty() {
            return Ok(vec![]);
        }
        let alarms = self.alarms.alarms().await?;
        // Each alarm a policy uses, once (the last one by its name, as a JavaScript Map keeps it).
        let mut used: Vec<&Alarm> = Vec::new();
        for a in raw.iter().flat_map(|p| linked(p, &alarms)) {
            match used.iter_mut().find(|u| u.name == a.name) {
                Some(slot) => *slot = a,
                None => used.push(a),
            }
        }
        let checks = used.iter().filter_map(|a| {
            let metric = a.metric.as_ref()?;
            Some(async move {
                Ok::<_, AutoScalingError>((a.name.clone(), self.alarms.has_data(metric).await?))
            })
        });
        let data: HashMap<String, bool> = try_join_all(checks).await?.into_iter().collect();
        let mut out: Vec<Policy> = raw
            .into_iter()
            .map(|p| {
                let policy_alarms = linked(&p, &alarms)
                    .into_iter()
                    .map(|a| PolicyAlarm {
                        name: a.name.clone(),
                        state: a.state,
                        on: on_state(a, &p.arn).unwrap_or(AlarmState::Alarm),
                        condition: alarm_condition(a),
                        threshold: a.threshold,
                        updated_at: a.updated_at.clone(),
                        actions_enabled: a.actions_enabled,
                        has_data: data.get(&a.name).copied(),
                    })
                    .collect();
                let mut policy = Policy {
                    name: p.name,
                    arn: p.arn,
                    kind: p.kind,
                    adjustment_type: p.adjustment_type,
                    scaling_adjustment: p.scaling_adjustment,
                    min_adjustment_magnitude: p.min_adjustment_magnitude,
                    cooldown: p.cooldown,
                    warmup: p.warmup,
                    steps: p.steps,
                    target: p.target,
                    enabled: p.enabled,
                    alarms: policy_alarms,
                    explain: vec![],
                };
                policy.explain =
                    explain_policy(&policy, &group.suspended, group.default_cooldown, &alarms);
                policy
            })
            .collect();
        out.sort_by(|a, b| js_cmp(&a.name, &b.name));
        Ok(out)
    }
}
