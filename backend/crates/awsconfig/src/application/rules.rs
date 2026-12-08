//! `web/src/server/config/rules.ts`: rules with their compliance, and a rule's page with each
//! resource's result and why.

use cloudtrail::domain::labels::utc;
use futures::future::{join_all, try_join_all};
use shared::{aws::iso_from_millis, error::AppError};
use stepfunctions::domain::collate::locale_cmp;

use super::{ConfigUseCases, R};
use crate::{
    domain::{
        EvaluationRecord, Param, Rule, RuleRecord, RuleResult, RuleSummary,
        catalog::{RECORDED_TYPES, rule_of, type_label},
        check,
        rules::{href_of, name_of, params_of, reason_in_sentence, result_order, trigger_of},
    },
    error::{AuditError, config},
};

impl ConfigUseCases {
    /// `allRules`: every page of DescribeConfigRules.
    async fn all_rules(&self, names: Option<&[String]>) -> R<Vec<RuleRecord>> {
        let mut rules = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self.config.rules(names, token).await.map_err(config)?;
            rules.extend(page);
            token = next;
            if token.is_none() {
                return Ok(rules);
            }
        }
    }

    /// `resultsOf`: every result of a rule, or those of these compliance types.
    async fn results_of(&self, name: &str, types: Option<&[String]>) -> R<Vec<EvaluationRecord>> {
        let mut results = Vec::new();
        let mut token = None;
        loop {
            let (page, next) = self
                .config
                .rule_results(name, types, token)
                .await
                .map_err(config)?;
            results.extend(page);
            token = next;
            if token.is_none() {
                return Ok(results);
            }
        }
    }

    async fn summaries_of(&self, rules: &[RuleRecord]) -> R<Vec<RuleSummary>> {
        if rules.is_empty() {
            return Ok(vec![]);
        }
        let names: Vec<String> = rules
            .iter()
            .map(|r| r.name.clone().unwrap_or_default())
            .collect();
        let non_compliant = ["NON_COMPLIANT".to_owned()];
        let (compliance, status, counts) = tokio::try_join!(
            async { self.config.compliance_by_rule(&names).await.map_err(config) },
            async { self.config.evaluation_status(&names).await.map_err(config) },
            try_join_all(names.iter().map(|n| async {
                Ok::<_, AuditError>(self.results_of(n, Some(&non_compliant)).await?.len())
            })),
        )?;
        Ok(rules
            .iter()
            .zip(names.iter())
            .zip(counts)
            .map(|((r, name), count)| {
                let c = compliance.iter().find(|(n, _)| n == name);
                let s = status.iter().find(|x| x.name.as_deref() == Some(name));
                let identifier = r.identifier.clone().unwrap_or_default();
                let known = (r.owner == "AWS").then(|| rule_of(&identifier)).flatten();
                RuleSummary {
                    name: name.clone(),
                    arn: r.arn.clone().unwrap_or_default(),
                    owner: r.owner.clone(),
                    label: known.map_or_else(|| identifier.clone(), |k| k.label.to_owned()),
                    identifier,
                    compliance: c.and_then(|(_, t)| t.clone()),
                    non_compliant: count,
                    last_evaluation: s.and_then(|s| s.last_success_ms).map(iso_from_millis),
                    last_error: s
                        .and_then(|s| s.last_error.clone())
                        .filter(|e| !e.is_empty()),
                    answers: known.map(|k| k.answers),
                }
            })
            .collect())
    }

    /// `listRules`: every rule with its compliance, by name.
    #[tracing::instrument(skip(self))]
    pub async fn list_rules(&self) -> R<Vec<RuleSummary>> {
        let mut out = self.summaries_of(&self.all_rules(None).await?).await?;
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(out)
    }

    /// `getRule`.
    #[tracing::instrument(skip(self))]
    pub async fn get_rule(&self, name: &str) -> R<Rule> {
        let names = [name.to_owned()];
        let rule = self
            .all_rules(Some(&names))
            .await?
            .into_iter()
            .next()
            .ok_or_else(|| {
                AuditError::Refused(AppError::not_found(
                    "RULE_NOT_FOUND",
                    "The rule does not exist",
                ))
            })?;
        let summary = self
            .summaries_of(std::slice::from_ref(&rule))
            .await?
            .into_iter()
            .next()
            .ok_or_else(|| {
                AuditError::Refused(AppError::not_found(
                    "RULE_NOT_FOUND",
                    "The rule does not exist",
                ))
            })?;
        let params = params_of(rule.input_parameters.as_deref());
        let arn = rule.arn.clone().unwrap_or_default();
        let (raw, recorder, counts, tags) = tokio::try_join!(
            self.results_of(name, None),
            self.recorder_of(),
            self.counts_of(),
            async { Ok(self.config.rule_tags(&arn).await.ok()) },
        )?;
        let mut results: Vec<RuleResult> = join_all(raw.iter().map(|e| {
            let kind = e.resource_type.clone().unwrap_or_default();
            let id = e.resource_id.clone().unwrap_or_default();
            let identifier = summary.identifier.clone();
            let params = &params;
            async move {
                let reason = match e.annotation.clone().filter(|a| !a.is_empty()) {
                    Some(a) => Some(a),
                    None => self.reason_of(&identifier, &kind, &id, params).await,
                };
                RuleResult {
                    type_label: type_label(&kind),
                    name: name_of(&kind, &id),
                    compliance: e
                        .compliance
                        .clone()
                        .unwrap_or_else(|| "INSUFFICIENT_DATA".into()),
                    time: e.time_ms.map(iso_from_millis),
                    reason,
                    href: href_of(&kind, &id),
                    kind,
                    id,
                }
            }
        }))
        .await;
        results.sort_by(|a, b| result_order((&a.compliance, &a.name), (&b.compliance, &b.name)));

        let known = (rule.owner == "AWS")
            .then(|| rule_of(&summary.identifier))
            .flatten();
        let scope_types = rule.scope_types.clone();
        let types: Vec<String> = if scope_types.is_empty() {
            known
                .map(|k| k.types.iter().map(|t| (*t).to_owned()).collect())
                .unwrap_or_default()
        } else {
            scope_types.clone()
        };
        let unrecorded: Vec<&String> = types
            .iter()
            .filter(|t| !RECORDED_TYPES.contains(&t.as_str()))
            .collect();
        let labels = |all: &[&String], sep: &str| {
            all.iter()
                .map(|t| type_label(t))
                .collect::<Vec<_>>()
                .join(sep)
        };
        let mut checks = Vec::new();
        match known {
            Some(k) if !k.answers => checks.push(check("Emulator", "fail", format!("The emulator gives {} no answer: it stays INSUFFICIENT_DATA whatever your resources look like. Check it on AWS.", summary.identifier))),
            None if rule.owner == "AWS" => checks.push(check("Emulator", "info", format!("The console doesn't know whether the emulator answers {}.", summary.identifier))),
            _ => {}
        }
        if !unrecorded.is_empty() {
            checks.push(check("Resource types", "fail", format!("The emulator doesn't record {} resources: this rule has nothing to evaluate here. On AWS it would.", labels(&unrecorded, ", ").to_lowercase())));
        } else if !types.is_empty() {
            let all: Vec<&String> = types.iter().collect();
            let n: usize = types
                .iter()
                .map(|t| counts.iter().find(|c| &c.kind == t).map_or(0, |c| c.count))
                .sum();
            checks.push(if n > 0 {
                check(
                    "Resource types",
                    "pass",
                    format!("Checks {}: {n} recorded.", labels(&all, " and ")),
                )
            } else {
                let stopped = if recorder.as_ref().is_some_and(|r| r.recording) {
                    ""
                } else {
                    ": the recorder is stopped"
                };
                check(
                    "Resource types",
                    "info",
                    format!(
                        "Checks {}, and none is recorded yet{stopped}.",
                        labels(&all, " and ")
                    ),
                )
            });
        } else {
            checks.push(check(
                "Resource types",
                "info",
                "Checks the account itself, not a resource.",
            ));
        }
        match &recorder {
            None => checks.push(check("Recorder", "fail", "No configuration recorder: set Config up before rules can see your resources.")),
            Some(r) if !r.recording => checks.push(check("Recorder", "info", "The recorder is stopped: new resources and changes aren't recorded. The emulator still evaluates what it has.")),
            Some(_) => {}
        }
        if let Some(e) = &summary.last_error {
            checks.push(check(
                "Evaluation",
                "fail",
                format!("The last evaluation failed: {e}."),
            ));
        } else if let Some(at) = &summary.last_evaluation {
            checks.push(check(
                "Evaluation",
                "pass",
                format!(
                    "Last evaluated at {}. Evaluate again after a change to see it here at once.",
                    utc(at)
                ),
            ));
        } else {
            checks.push(check(
                "Evaluation",
                "info",
                "Not evaluated yet: evaluate it.",
            ));
        }
        let bad: Vec<&RuleResult> = results
            .iter()
            .filter(|r| r.compliance == "NON_COMPLIANT")
            .collect();
        let good = results
            .iter()
            .filter(|r| r.compliance == "COMPLIANT")
            .count();
        if !results.is_empty() {
            checks.push(check(
                "Results",
                if bad.is_empty() { "pass" } else { "fail" },
                format!("{good} compliant, {} non-compliant.", bad.len()),
            ));
        }
        let verdict = if !bad.is_empty() {
            let who = if bad.len() == 1 {
                "One resource breaks".to_owned()
            } else {
                format!("{} resources break", bad.len())
            };
            let listed: Vec<String> = bad
                .iter()
                .take(3)
                .map(|r| match r.reason.as_deref().filter(|x| !x.is_empty()) {
                    Some(reason) => format!("{} ({})", r.name, reason_in_sentence(reason)),
                    None => r.name.clone(),
                })
                .collect();
            let more = if bad.len() > 3 { ", and more" } else { "" };
            format!("{who} this rule: {}{more}.", listed.join(", "))
        } else if good > 0 {
            format!("Every evaluated resource follows this rule ({good}).")
        } else {
            checks.iter().find(|c| c.result == "fail").map_or_else(
                || "No result yet: evaluate the rule.".to_owned(),
                |c| c.text.clone(),
            )
        };
        let description = rule
            .description
            .clone()
            .filter(|d| !d.is_empty())
            .or_else(|| known.map(|k| k.description.to_owned()))
            .unwrap_or_default();
        Ok(Rule {
            description,
            params: params
                .into_iter()
                .map(|(key, value)| Param { key, value })
                .collect(),
            scope_types,
            trigger: trigger_of(rule.max_frequency.as_deref(), rule.message_type.as_deref()),
            results,
            verdict,
            checks,
            tags: tags.unwrap_or_default(),
            summary,
        })
    }
}
