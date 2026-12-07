use std::collections::HashMap;

use futures::future::try_join_all;

use super::CloudWatchUseCases;
use crate::{
    domain::{
        ActionKind, ActionTopic, Alarm, AlarmAction, AlarmDetails, AlarmState, Child, HistoryItem,
        MetricQuery, WindowPoint,
        explain::explain_of,
        rules::{action_kind, breaches, children_of, last_part, window_periods},
    },
    error::CloudWatchError,
};

type R<T> = Result<T, CloudWatchError>;

impl CloudWatchUseCases {
    /// The alarm with its evaluation window, children, actions followed to their subscribers,
    /// history, and how it decides.
    #[tracing::instrument(skip(self))]
    pub async fn get_alarm(&self, name: &str) -> R<AlarmDetails> {
        let found = self.alarm_named(name).await?;
        let a = found.alarm;
        let child_names = a.rule.as_deref().map(children_of).unwrap_or_default();
        let (window, actions, history, child_alarms) = tokio::try_join!(
            self.window_of(&a),
            self.actions_of(&a),
            self.history_of(name),
            async {
                if child_names.is_empty() {
                    Ok(vec![])
                } else {
                    self.all_alarms(Some(&child_names)).await
                }
            },
        )?;
        let children: Vec<Child> = child_names
            .iter()
            .map(|n| Child {
                name: n.clone(),
                state: child_alarms.iter().find(|c| &c.name == n).map(|c| c.state),
            })
            .collect();
        let explain = explain_of(&a, &actions, &children);
        Ok(AlarmDetails {
            alarm: a,
            description: found.description,
            window,
            children,
            actions,
            history,
            explain,
        })
    }

    /// The last periods of the alarm's metric: the evaluation window and what came before.
    async fn window_of(&self, a: &Alarm) -> R<Option<Vec<WindowPoint>>> {
        let comparison = a.comparison.as_deref().filter(|c| !c.is_empty());
        let (Some(m), Some(op), Some(threshold)) = (&a.metric, comparison, a.threshold) else {
            return Ok(None);
        };
        let query = MetricQuery {
            namespace: m.namespace.clone(),
            name: m.name.clone(),
            dimensions: m.dimensions.clone(),
            stat: m.stat.clone(),
            period: m.period,
        };
        let seconds = i64::from(m.period) * window_periods(a.evaluation_periods);
        let points = self.points_of(&query, seconds).await?;
        Ok(Some(
            points
                .into_iter()
                .map(|p| WindowPoint {
                    breaching: breaches(op, p.v, threshold),
                    t: p.t,
                    v: p.v,
                })
                .collect(),
        ))
    }

    /// Each action in order (ALARM, OK, INSUFFICIENT_DATA); an SNS topic is read once.
    async fn actions_of(&self, a: &Alarm) -> R<Vec<AlarmAction>> {
        let list: Vec<(&String, AlarmState)> = a
            .alarm_actions
            .iter()
            .map(|arn| (arn, AlarmState::Alarm))
            .chain(a.ok_actions.iter().map(|arn| (arn, AlarmState::Ok)))
            .chain(
                a.insufficient_actions
                    .iter()
                    .map(|arn| (arn, AlarmState::InsufficientData)),
            )
            .collect();
        let mut topic_arns: Vec<&String> = Vec::new();
        for (arn, _) in &list {
            if action_kind(arn) == ActionKind::Sns && !topic_arns.contains(arn) {
                topic_arns.push(arn);
            }
        }
        let read = topic_arns.iter().map(|arn| async move {
            let subs = self.topics.subscriptions(arn).await?;
            Ok::<_, CloudWatchError>((
                arn.as_str(),
                ActionTopic {
                    exists: subs.is_some(),
                    subscriptions: subs.unwrap_or_default(),
                },
            ))
        });
        let topics: HashMap<&str, ActionTopic> = try_join_all(read).await?.into_iter().collect();
        Ok(list
            .into_iter()
            .map(|(arn, on)| {
                let kind = action_kind(arn);
                AlarmAction {
                    arn: arn.clone(),
                    on,
                    kind,
                    name: last_part(arn),
                    topic: (kind == ActionKind::Sns)
                        .then(|| topics.get(arn.as_str()).cloned())
                        .flatten(),
                }
            })
            .collect())
    }

    /// The latest items, newest first.
    async fn history_of(&self, name: &str) -> R<Vec<HistoryItem>> {
        let mut items = self.store.history(name).await?;
        items.sort_by(|x, y| {
            y.at.as_deref()
                .unwrap_or_default()
                .cmp(x.at.as_deref().unwrap_or_default())
        });
        Ok(items)
    }
}
