//! Step Functions use cases, all methods on [`StepFunctionsUseCases`].

use std::{collections::HashMap, sync::Arc};

use futures::future::try_join_all;

use crate::{
    domain::{HistoryEvent, RoleCheck, collate::locale_cmp, rules::Task},
    error::{StatesError, states},
    ports::out::{LogStore, RoleStore, StatesStore},
};

mod delete_machine;
mod get_execution;
mod get_machine;
mod list_machines;
mod put_machine;
mod redrive_execution;
mod send_token;
mod start_execution;
mod stop_execution;
mod test_state;

type R<T> = Result<T, StatesError>;

/// The longest text a reply carries (an input, an output, a cause).
pub(crate) const MAX_TEXT: usize = 32_768;
/// How many events of a history are read at most.
const MAX_EVENTS: usize = 2_000;

#[derive(Clone)]
pub struct StepFunctionsUseCases {
    store: Arc<dyn StatesStore>,
    roles: Arc<dyn RoleStore>,
    logs: Arc<dyn LogStore>,
    /// The emulator's region, for the log group ARNs the console writes.
    region: String,
}

impl StepFunctionsUseCases {
    pub fn new(
        store: Arc<dyn StatesStore>,
        roles: Arc<dyn RoleStore>,
        logs: Arc<dyn LogStore>,
        region: String,
    ) -> Self {
        Self {
            store,
            roles,
            logs,
            region,
        }
    }

    /// Every event of an execution, up to [`MAX_EVENTS`] (and the page that passes it).
    async fn history(&self, arn: &str) -> R<Vec<HistoryEvent>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (events, next) = self.store.history(arn, token).await.map_err(states)?;
            out.extend(events);
            token = next;
            if token.is_none() || out.len() >= MAX_EVENTS {
                return Ok(out);
            }
        }
    }

    /// Whether the role may do each thing the tasks need, grouped by action and resource; and
    /// whether the role exists.
    async fn role_checks(&self, role_arn: &str, tasks: &[Task]) -> R<(bool, Vec<RoleCheck>)> {
        let name = crate::domain::rules::role_name_of(role_arn);
        if !self.roles.exists(&name).await? {
            return Ok((false, vec![]));
        }
        let mut wanted: Vec<RoleCheck> = Vec::new();
        let mut index: HashMap<String, usize> = HashMap::new();
        for t in tasks {
            for n in &t.needs {
                let key = format!("{} {}", n.action, n.resource);
                match index.get(&key) {
                    Some(&i) => {
                        if !wanted[i].states.contains(&t.state) {
                            wanted[i].states.push(t.state.clone());
                        }
                    }
                    None => {
                        index.insert(key, wanted.len());
                        wanted.push(RoleCheck {
                            action: n.action.clone(),
                            resource: n.resource.clone(),
                            decision: "implicitDeny".into(),
                            states: vec![t.state.clone()],
                        });
                    }
                }
            }
        }
        let mut by_resource: Vec<(String, Vec<usize>)> = Vec::new();
        for (i, c) in wanted.iter().enumerate() {
            match by_resource.iter_mut().find(|(r, _)| *r == c.resource) {
                Some((_, list)) => list.push(i),
                None => by_resource.push((c.resource.clone(), vec![i])),
            }
        }
        let results = try_join_all(by_resource.iter().map(|(resource, checks)| {
            let actions: Vec<String> = checks.iter().map(|&i| wanted[i].action.clone()).collect();
            async move { self.roles.simulate(role_arn, &actions, resource).await }
        }))
        .await?;
        for ((_, checks), decisions) in by_resource.iter().zip(results) {
            for (action, decision) in decisions {
                if let Some(&i) = checks.iter().find(|&&i| wanted[i].action == action) {
                    wanted[i].decision = decision;
                }
            }
        }
        wanted.sort_by(|a, b| {
            locale_cmp(&a.action, &b.action).then_with(|| locale_cmp(&a.resource, &b.resource))
        });
        Ok((true, wanted))
    }
}

/// Milliseconds since the Unix epoch, as `Date.now()`.
pub(crate) fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// Milliseconds from one ISO time to another.
pub(crate) fn span(start: Option<&str>, stop: Option<&str>) -> Option<i64> {
    use crate::domain::rules::millis;
    Some(millis(stop?)? - millis(start?)?)
}
