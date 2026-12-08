//! `web/src/server/config/resources.ts`: recorded resources with their compliance, and a
//! resource's configuration history and rule results.

use std::collections::HashMap;

use futures::future::join_all;
use shared::aws::iso_from_millis;
use stepfunctions::domain::collate::locale_cmp;

use super::{ConfigUseCases, R};
use crate::{
    domain::{
        ItemRecord, Resource, ResourceList, ResourceRuleResult, ResourceSummary,
        catalog::{RECORDED_TYPES, type_label},
        rules::{href_of, item_of, name_of, params_of},
    },
    error::config,
};

/// How many configuration items a resource's page reads, at most (and a page more).
const HISTORY_LIMIT: usize = 200;

impl ConfigUseCases {
    /// `complianceOf`: each resource's compliance, by ID.
    async fn compliance_of(&self, kind: &str) -> R<HashMap<String, String>> {
        let mut map = HashMap::new();
        let mut token = None;
        loop {
            let (page, next) = self
                .config
                .compliance_by_resource(kind, token)
                .await
                .map_err(config)?;
            map.extend(page);
            token = next;
            if token.is_none() {
                return Ok(map);
            }
        }
    }

    /// Every recorded resource of one type: (ID, name).
    async fn ids_of(&self, kind: &str) -> R<Vec<(String, String)>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.config.discovered(kind, token).await.map_err(config)?;
            out.extend(page.into_iter().map(|(id, name)| {
                let name = name
                    .filter(|n| !n.is_empty())
                    .unwrap_or_else(|| name_of(kind, &id));
                (id, name)
            }));
            token = next;
            if token.is_none() {
                return Ok(out);
            }
        }
    }

    /// `listResources`: recorded resources of one type, or of every type with a count.
    #[tracing::instrument(skip(self))]
    pub async fn list_resources(&self, kind: &str) -> R<ResourceList> {
        let counts = self.counts_of().await?;
        let mut types: Vec<String> = Vec::new();
        if kind.is_empty() {
            for t in counts
                .iter()
                .map(|c| c.kind.clone())
                .chain(RECORDED_TYPES.iter().map(|t| (*t).to_owned()))
            {
                if !types.contains(&t) {
                    types.push(t);
                }
            }
        } else {
            types.push(kind.to_owned());
        }
        let mut resources = Vec::new();
        for t in &types {
            let (compliance, ids) = tokio::try_join!(self.compliance_of(t), self.ids_of(t))?;
            resources.extend(ids.into_iter().map(|(id, name)| ResourceSummary {
                kind: t.clone(),
                type_label: type_label(t),
                href: href_of(t, &id),
                compliance: compliance.get(&id).cloned(),
                id,
                name,
            }));
        }
        resources.sort_by(|a, b| {
            locale_cmp(&a.kind, &b.kind).then_with(|| locale_cmp(&a.name, &b.name))
        });
        Ok(ResourceList {
            resources,
            types: counts,
        })
    }

    /// `getResource`.
    #[tracing::instrument(skip(self))]
    pub async fn get_resource(&self, kind: &str, id: &str) -> R<Resource> {
        let mut items: Vec<ItemRecord> = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.config.history(kind, id, token).await.map_err(config)?;
            items.extend(page);
            token = next;
            if token.is_none() || items.len() >= HISTORY_LIMIT {
                break;
            }
        }
        items.sort_by(|a, b| {
            b.time_ms
                .unwrap_or_default()
                .cmp(&a.time_ms.unwrap_or_default())
        });
        let results = self
            .config
            .resource_results(kind, id)
            .await
            .map_err(config)?;
        let mut rule_names: Vec<String> = Vec::new();
        for r in &results {
            if let Some(n) = r.rule.as_ref().filter(|n| !n.is_empty())
                && !rule_names.contains(n)
            {
                rule_names.push(n.clone());
            }
        }
        let rules = if rule_names.is_empty() {
            vec![]
        } else {
            self.config
                .rules(Some(&rule_names), None)
                .await
                .map_err(config)?
                .0
        };
        let mut rule_results: Vec<ResourceRuleResult> = join_all(results.iter().map(|r| {
            let name = r.rule.clone().unwrap_or_default();
            let rule = rules
                .iter()
                .find(|x| x.name.as_deref() == Some(name.as_str()));
            async move {
                let reason = match r.annotation.clone().filter(|a| !a.is_empty()) {
                    Some(a) => Some(a),
                    None => match rule {
                        Some(rule) => {
                            let params = params_of(rule.input_parameters.as_deref());
                            let identifier = rule.identifier.clone().unwrap_or_default();
                            self.reason_of(&identifier, kind, id, &params).await
                        }
                        None => None,
                    },
                };
                ResourceRuleResult {
                    rule: name,
                    compliance: r
                        .compliance
                        .clone()
                        .unwrap_or_else(|| "INSUFFICIENT_DATA".into()),
                    time: r.time_ms.map(iso_from_millis),
                    reason,
                }
            }
        }))
        .await;
        rule_results.sort_by(|a, b| locale_cmp(&a.rule, &b.rule));
        let worst = if rule_results.iter().any(|r| r.compliance == "NON_COMPLIANT") {
            Some("NON_COMPLIANT".to_owned())
        } else if rule_results.iter().any(|r| r.compliance == "COMPLIANT") {
            Some("COMPLIANT".to_owned())
        } else {
            None
        };
        let first = items.first();
        Ok(Resource {
            summary: ResourceSummary {
                kind: kind.to_owned(),
                type_label: type_label(kind),
                id: id.to_owned(),
                name: first
                    .and_then(|f| f.resource_name.clone())
                    .filter(|n| !n.is_empty())
                    .unwrap_or_else(|| name_of(kind, id)),
                href: href_of(kind, id),
                compliance: worst,
            },
            arn: first.and_then(|f| f.arn.clone()),
            history: items.iter().map(item_of).collect(),
            rules: rule_results,
        })
    }
}
