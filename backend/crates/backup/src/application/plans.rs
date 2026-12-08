//! `web/src/server/backup/plans.ts`: plans with their rules and resource assignments.

use stepfunctions::domain::collate::locale_cmp;

use super::{BackupUseCases, R};
use crate::{
    domain::{
        Plan, PlanBody, PlanInput, PlanSummary, Selection, SelectionBody, SelectionInput,
        TagCondition,
        rules::{matches_of, plan_checks, rules_of},
    },
    error::backup,
};

use glue::domain::rules::iso;

impl BackupUseCases {
    /// `listPlans`: by name, each with its number of rules.
    #[tracing::instrument(skip(self))]
    pub async fn list_plans(&self) -> R<Vec<PlanSummary>> {
        let mut out = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.backup.plans(token).await.map_err(backup)?;
            for p in page {
                let id = p.id.clone().unwrap_or_default();
                let plan = self.backup.plan(&id).await.map_err(backup)?;
                out.push(PlanSummary {
                    id,
                    arn: p.arn.unwrap_or_default(),
                    name: p.name.unwrap_or_default(),
                    version: p.version.unwrap_or_default(),
                    created: iso(p.created_ms),
                    last_run: iso(p.last_run_ms),
                    rule_count: plan.rules.len(),
                });
            }
            token = next;
            if token.is_none() {
                break;
            }
        }
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }

    /// `getPlan`: its rules, its resource assignments with what each picks now, and checks.
    #[tracing::instrument(skip(self))]
    pub async fn get_plan(&self, id: &str) -> R<Plan> {
        let p = self.backup.plan(id).await.map_err(backup)?;
        let rules = rules_of(&p);
        let listed = self.backup.selections(id).await.map_err(backup)?;
        let resources = if listed.is_empty() {
            vec![]
        } else {
            self.list_resources().await?
        };
        let mut selections = Vec::new();
        for s in listed {
            let sid = s.id.clone().unwrap_or_default();
            let full = self
                .backup
                .selection(id, &sid)
                .await
                .map_err(backup)?
                .unwrap_or_default();
            selections.push(Selection {
                id: sid,
                name: s.name.unwrap_or_default(),
                role_arn: s.role_arn.unwrap_or_default(),
                matches: matches_of(&resources, &full.resources, &full.tags),
                tags: full
                    .tags
                    .iter()
                    .map(|(key, value)| TagCondition {
                        key: key.clone(),
                        value: value.clone(),
                    })
                    .collect(),
                resources: full.resources,
            });
        }
        let vaults: Vec<String> = self
            .list_vaults()
            .await?
            .into_iter()
            .map(|v| v.name)
            .collect();
        let checks = plan_checks(&rules, &selections, &vaults);
        Ok(Plan {
            id: id.to_owned(),
            arn: p.arn.unwrap_or_default(),
            name: p.name.unwrap_or_default(),
            version: p.version.unwrap_or_default(),
            created: iso(p.created_ms),
            last_run: iso(p.last_run_ms),
            rules,
            selections,
            checks,
        })
    }

    /// `putPlan`: creates it, or updates the plan with `id`.
    #[tracing::instrument(skip(self))]
    pub async fn put_plan(&self, b: &PlanBody) -> R<String> {
        let some = |n: i64| (n != 0).then_some(n);
        let input = PlanInput {
            name: b.name.clone(),
            rule_name: b.rule_name.clone(),
            vault: b.vault.clone(),
            schedule: (!b.schedule.is_empty()).then(|| b.schedule.clone()),
            start_window: b.start_window_minutes,
            completion_window: b.completion_window_minutes,
            lifecycle: (b.cold_after_days != 0 || b.delete_after_days != 0)
                .then(|| (some(b.cold_after_days), some(b.delete_after_days))),
        };
        if !b.id.is_empty() {
            self.backup
                .update_plan(&b.id, &input)
                .await
                .map_err(backup)?;
            return Ok(b.id.clone());
        }
        Ok(self
            .backup
            .create_plan(&input)
            .await
            .map_err(backup)?
            .unwrap_or_default())
    }

    /// `deletePlan`: its resource assignments, then the plan.
    #[tracing::instrument(skip(self))]
    pub async fn delete_plan(&self, id: &str) -> R<()> {
        let selections = self.backup.selections(id).await.map_err(backup)?;
        for s in selections {
            self.backup
                .delete_selection(id, s.id.as_deref().unwrap_or_default())
                .await
                .map_err(backup)?;
        }
        self.backup.delete_plan(id).await.map_err(backup)
    }

    #[tracing::instrument(skip(self))]
    pub async fn put_selection(&self, b: &SelectionBody) -> R<String> {
        let input = SelectionInput {
            plan_id: b.plan_id.clone(),
            name: b.name.clone(),
            role_arn: b.role_arn.clone(),
            resources: (!b.resources.is_empty()).then(|| b.resources.clone()),
            tag: (!b.tag_key.is_empty()).then(|| (b.tag_key.clone(), b.tag_value.clone())),
        };
        Ok(self
            .backup
            .create_selection(&input)
            .await
            .map_err(backup)?
            .unwrap_or_default())
    }

    #[tracing::instrument(skip(self))]
    pub async fn delete_selection(&self, plan_id: &str, id: &str) -> R<()> {
        self.backup
            .delete_selection(plan_id, id)
            .await
            .map_err(backup)
    }
}
