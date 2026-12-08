//! Usage plans (keys.ts: listPlans, putPlan, deletePlan, planUsage).

use std::collections::HashMap;

use super::{ApiGatewayUseCases, R, now_ms};
use crate::{
    domain::{
        KeyRef, KeyUsage, Patch, PlanInput, PlanStage, Usage, UsageDay, UsagePlan,
        collate::locale_cmp, explain::iso_of_millis,
    },
    error::{API_MISSING, KEY_MISSING, PLAN_MISSING, gateway},
};

const DAY_MS: i64 = 86_400_000;

/// `day(d)`: the UTC date, YYYY-MM-DD.
fn day(ms: i64) -> String {
    iso_of_millis(ms as f64)
        .map(|s| s[..10].to_owned())
        .unwrap_or_default()
}

/// The plan's "apiId:stage" pairs.
fn stage_keys(stages: &[(String, String)]) -> Vec<String> {
    stages.iter().map(|(a, s)| format!("{a}:{s}")).collect()
}

impl ApiGatewayUseCases {
    pub async fn list_plans(&self) -> R<Vec<UsagePlan>> {
        let (plans, apis, keys) = futures::try_join!(
            self.all_plans(),
            async { self.store.rest_apis().await.map_err(gateway(API_MISSING)) },
            async { self.store.keys(false).await.map_err(gateway(API_MISSING)) },
        )?;
        let names: HashMap<String, String> = apis
            .into_iter()
            .map(|a| (a.id.unwrap_or_default(), a.name.unwrap_or_default()))
            .collect();
        let enabled: HashMap<String, bool> = keys
            .into_iter()
            .map(|k| (k.id.unwrap_or_default(), k.enabled.unwrap_or(false)))
            .collect();
        let mut out: Vec<UsagePlan> = plans
            .into_iter()
            .map(|p| UsagePlan {
                stages: p
                    .api_stages
                    .into_iter()
                    .map(|(api_id, stage)| PlanStage {
                        api_name: names.get(&api_id).cloned(),
                        api_id,
                        stage,
                    })
                    .collect(),
                keys: p
                    .keys
                    .into_iter()
                    .map(|k| KeyRef {
                        enabled: enabled.get(&k.id).copied().unwrap_or(false),
                        ..k
                    })
                    .collect(),
                id: p.id,
                name: p.name,
                description: p.description,
                throttle: p.throttle,
                quota: p.quota,
            })
            .collect();
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name).then_with(|| locale_cmp(&a.id, &b.id)));
        Ok(out)
    }

    pub async fn put_plan(&self, b: &PlanInput) -> R<String> {
        let mut current_keys: Vec<String> = Vec::new();
        let id = match b.id.as_deref().filter(|s| !s.is_empty()) {
            None => self
                .store
                .create_plan(
                    &b.name,
                    Some(b.description.as_str()).filter(|s| !s.is_empty()),
                    b.throttle,
                    b.quota.as_ref().map(|q| (q.limit, q.period.as_str())),
                    &b.stages,
                )
                .await
                .map_err(gateway(API_MISSING))?,
            Some(id) => {
                let current = self.store.plan(id).await.map_err(gateway(PLAN_MISSING))?;
                let current_stages: Vec<String> = current
                    .api_stages
                    .iter()
                    .map(|(a, s)| {
                        format!(
                            "{}:{}",
                            a.as_deref().unwrap_or("undefined"),
                            s.as_deref().unwrap_or("undefined")
                        )
                    })
                    .collect();
                current_keys = self
                    .all_plans()
                    .await?
                    .into_iter()
                    .find(|p| p.id == id)
                    .map(|p| p.keys.into_iter().map(|k| k.id).collect())
                    .unwrap_or_default();
                let wanted = stage_keys(&b.stages);
                let mut ops = vec![
                    Patch::replace("/name", b.name.clone()),
                    Patch::replace("/description", b.description.clone()),
                ];
                match b.throttle {
                    Some(t) => {
                        ops.push(Patch::replace(
                            "/throttle/rateLimit",
                            crate::domain::explain::js_string(t.rate),
                        ));
                        ops.push(Patch::replace("/throttle/burstLimit", t.burst.to_string()));
                    }
                    None if current.throttle.is_some() => {
                        ops.push(Patch::remove("/throttle", None))
                    }
                    None => {}
                }
                match &b.quota {
                    Some(q) => {
                        ops.push(Patch::replace("/quota/limit", q.limit.to_string()));
                        ops.push(Patch::replace("/quota/period", q.period.clone()));
                    }
                    None if current.quota.is_some() => ops.push(Patch::remove("/quota", None)),
                    None => {}
                }
                for s in wanted.iter().filter(|s| !current_stages.contains(s)) {
                    ops.push(Patch::add("/apiStages", s.clone()));
                }
                for s in current_stages.iter().filter(|s| !wanted.contains(s)) {
                    ops.push(Patch::remove("/apiStages", Some(s.clone())));
                }
                self.store
                    .patch_plan(id, &ops)
                    .await
                    .map_err(gateway(PLAN_MISSING))?;
                id.to_owned()
            }
        };
        for key in b.key_ids.iter().filter(|k| !current_keys.contains(k)) {
            self.store
                .add_plan_key(&id, key)
                .await
                .map_err(gateway(KEY_MISSING))?;
        }
        for key in current_keys.iter().filter(|k| !b.key_ids.contains(k)) {
            self.store
                .remove_plan_key(&id, key)
                .await
                .map_err(gateway(KEY_MISSING))?;
        }
        Ok(id)
    }

    pub async fn delete_plan(&self, id: &str) -> R<()> {
        let missing = gateway(PLAN_MISSING);
        let plan = self.store.plan(id).await.map_err(&missing)?;
        let ops: Vec<Patch> = plan
            .api_stages
            .iter()
            .map(|(a, s)| {
                Patch::remove(
                    "/apiStages",
                    Some(format!(
                        "{}:{}",
                        a.as_deref().unwrap_or("undefined"),
                        s.as_deref().unwrap_or("undefined")
                    )),
                )
            })
            .collect();
        if !ops.is_empty() {
            self.store.patch_plan(id, &ops).await.map_err(&missing)?;
        }
        self.store.delete_plan(id).await.map_err(&missing)
    }

    pub async fn plan_usage(&self, id: &str) -> R<Usage> {
        let plan = self.list_plans().await?.into_iter().find(|p| p.id == id);
        if plan.is_none() {
            self.store.plan(id).await.map_err(gateway(PLAN_MISSING))?;
        }
        let end = now_ms();
        let start = end - 6 * DAY_MS;
        let rows = self
            .store
            .usage(id, None, &day(start), &day(end))
            .await
            .map_err(gateway(PLAN_MISSING))?;
        let days: Vec<String> = (0..7).map(|i| day(start + i * DAY_MS)).collect();
        let keys = plan
            .map(|p| p.keys)
            .unwrap_or_default()
            .into_iter()
            .map(|k| {
                let empty = Vec::new();
                let r = rows.get(&k.id).unwrap_or(&empty);
                KeyUsage {
                    days: days
                        .iter()
                        .enumerate()
                        .map(|(i, d)| UsageDay {
                            day: d.clone(),
                            used: r.get(i).and_then(|x| x.first()).copied().unwrap_or(0),
                            remaining: r.get(i).and_then(|x| x.get(1)).copied().unwrap_or(0),
                        })
                        .collect(),
                    id: k.id,
                    name: k.name,
                }
            })
            .collect();
        Ok(Usage {
            plan: id.to_owned(),
            start: day(start),
            end: day(end),
            keys,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{DAY_MS, day, stage_keys};

    #[test]
    fn writes_days_and_stages_as_the_console_does() {
        assert_eq!(day(0), "1970-01-01");
        assert_eq!(day(DAY_MS * 365 - 1), "1970-12-31");
        assert_eq!(
            stage_keys(&[("a1".into(), "dev".into())]),
            vec!["a1:dev".to_owned()]
        );
    }
}
