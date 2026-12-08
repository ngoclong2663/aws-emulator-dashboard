use std::cmp::Ordering;

use futures::future::join_all;

use super::{R, StepFunctionsUseCases};
use crate::{
    domain::{
        Logging, Machine, MachineAlias,
        collate::locale_cmp,
        json::{parse, pretty},
        rules::{Parsed, arn_parts, last_part, log_group_of, parse_definition, role_name_of},
    },
    error::states,
};

/// `Number(s)`: "" is 0, anything that isn't a number is NaN.
fn js_number(s: &str) -> f64 {
    let t = s.trim();
    if t.is_empty() {
        0.0
    } else {
        t.parse::<f64>().unwrap_or(f64::NAN)
    }
}

/// The definition indented by two spaces, or as it came when it isn't JSON.
fn pretty_json(text: &str) -> String {
    parse(text).map_or_else(|_| text.to_owned(), |v| pretty(&v))
}

impl StepFunctionsUseCases {
    /// A state machine: its states in run order, what the role may do, its executions,
    /// versions, aliases and tags.
    #[tracing::instrument(skip(self))]
    pub async fn get_machine(&self, arn: &str) -> R<Machine> {
        let m = self.store.machine(arn).await.map_err(states)?;
        let machine_arn = m.arn.clone().unwrap_or_else(|| arn.to_owned());
        let (region, account) = arn_parts(&machine_arn);
        let kind = m.kind.clone().unwrap_or_else(|| "STANDARD".into());
        let definition = m.definition.clone().unwrap_or_default();
        let (parsed, invalid) = match parse_definition(&definition, &region, &account) {
            Ok(p) => (p, None),
            Err(e) => (Parsed::default(), Some(e)),
        };
        let role_arn = m.role_arn.clone().unwrap_or_default();
        let (role, executions, versions, aliases, tags) = tokio::join!(
            self.role_checks(&role_arn, &parsed.tasks),
            async {
                if kind == "STANDARD" {
                    self.store.executions(arn).await.map_err(states)
                } else {
                    Ok(vec![])
                }
            },
            self.store.versions(arn),
            self.store.aliases(arn),
            self.store.tags(arn),
        );
        let (role_exists, role) = role?;
        let mut executions = executions?;
        let mut versions = versions.unwrap_or_default();
        let aliases = aliases.unwrap_or_default();
        let mut tags = tags.unwrap_or_default();
        let mut aliases: Vec<MachineAlias> =
            join_all(aliases.iter().take(20).map(|a| async move {
                self.store.alias(a).await.unwrap_or_else(|_| MachineAlias {
                    name: last_part(a, ':'),
                    arn: a.clone(),
                    routes: vec![],
                })
            }))
            .await;
        executions.sort_by(|a, b| {
            locale_cmp(
                b.start.as_deref().unwrap_or_default(),
                a.start.as_deref().unwrap_or_default(),
            )
            .then_with(|| locale_cmp(&a.name, &b.name))
        });
        versions.sort_by(|a, b| {
            let d = js_number(&b.version) - js_number(&a.version);
            d.partial_cmp(&0.0).unwrap_or(Ordering::Equal)
        });
        aliases.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        tags.sort_by(|a, b| locale_cmp(&a.key, &b.key));
        Ok(Machine {
            arn: machine_arn,
            name: m.name.unwrap_or_default(),
            kind,
            status: m.status.unwrap_or_else(|| "ACTIVE".into()),
            created: m.created,
            description: m.description.unwrap_or_default(),
            role_name: role_name_of(&role_arn),
            role_arn,
            role_exists,
            definition: pretty_json(&definition),
            invalid,
            start_at: parsed.start_at,
            timeout_seconds: parsed.timeout_seconds,
            states: parsed.states,
            role,
            logging: Logging {
                level: m.log_level.unwrap_or_else(|| "OFF".into()),
                include_execution_data: m.include_execution_data.unwrap_or(false),
                log_group: log_group_of(m.log_group_arn.as_deref()),
            },
            executions,
            versions,
            aliases,
            tags,
        })
    }
}
