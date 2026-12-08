import "server-only";

import {
  type ConfigRule,
  DescribeComplianceByConfigRuleCommand,
  DescribeConfigRuleEvaluationStatusCommand,
  DescribeConfigRulesCommand,
  type EvaluationResult,
  GetComplianceDetailsByConfigRuleCommand,
  ListTagsForResourceCommand,
} from "@aws-sdk/client-config-service";

import { RECORDED_TYPES, ruleOf, typeLabel } from "@/features/config/lib/rules";
import type { TCheck, TCompliance, TRule, TRuleResult, TRuleSummary } from "@/features/config/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { reasonOf } from "./reasons";
import { utc } from "@/server/cloudtrail/shared";

import { check, config, hrefOf, iso, nameOf } from "./shared";
import { countsOf, recorderOf } from "./status";

async function allRules(names?: string[]): Promise<ConfigRule[]> {
  const { configservice } = await getClients();
  const rules: ConfigRule[] = [];
  let token: string | undefined;
  do {
    const page = await config(() => configservice.send(new DescribeConfigRulesCommand({ ConfigRuleNames: names, NextToken: token })));
    rules.push(...(page.ConfigRules ?? []));
    token = page.NextToken || undefined;
  } while (token);
  return rules;
}

async function resultsOf(name: string, types?: TCompliance[]): Promise<EvaluationResult[]> {
  const { configservice } = await getClients();
  const results: EvaluationResult[] = [];
  let token: string | undefined;
  do {
    const page = await config(() => configservice.send(new GetComplianceDetailsByConfigRuleCommand({ ConfigRuleName: name, ComplianceTypes: types, NextToken: token, Limit: 100 })));
    results.push(...(page.EvaluationResults ?? []));
    token = page.NextToken || undefined;
  } while (token);
  return results;
}

const paramsOf = (r: ConfigRule): Record<string, string> => {
  try {
    const p = JSON.parse(r.InputParameters || "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, String(v)]));
  } catch {
    return {};
  }
};

async function summariesOf(rules: ConfigRule[]): Promise<TRuleSummary[]> {
  const { configservice } = await getClients();
  if (!rules.length) return [];
  const names = rules.map((r) => r.ConfigRuleName ?? "");
  const [compliance, status, nonCompliant] = await Promise.all([
    config(() => configservice.send(new DescribeComplianceByConfigRuleCommand({ ConfigRuleNames: names }))),
    config(() => configservice.send(new DescribeConfigRuleEvaluationStatusCommand({ ConfigRuleNames: names }))),
    Promise.all(names.map((n) => resultsOf(n, ["NON_COMPLIANT"]).then((r) => r.length))),
  ]);
  return rules.map((r, i) => {
    const name = names[i];
    const c = compliance.ComplianceByConfigRules?.find((x) => x.ConfigRuleName === name);
    const s = status.ConfigRulesEvaluationStatus?.find((x) => x.ConfigRuleName === name);
    const identifier = r.Source?.SourceIdentifier ?? "";
    const known = r.Source?.Owner === "AWS" ? ruleOf(identifier) : null;
    return {
      name,
      arn: r.ConfigRuleArn ?? "",
      owner: r.Source?.Owner ?? "",
      identifier,
      label: known?.label ?? identifier,
      compliance: (c?.Compliance?.ComplianceType as TCompliance | undefined) ?? null,
      nonCompliant: nonCompliant[i],
      lastEvaluation: iso(s?.LastSuccessfulEvaluationTime),
      lastError: s?.LastErrorMessage || null,
      answers: known ? known.answers : null,
    };
  });
}

export async function listRules(): Promise<TRuleSummary[]> {
  return (await summariesOf(await allRules())).sort((a, b) => a.name.localeCompare(b.name));
}

const ORDER: Record<TCompliance, number> = { NON_COMPLIANT: 0, INSUFFICIENT_DATA: 1, NOT_APPLICABLE: 2, COMPLIANT: 3 };

export async function getRule(name: string): Promise<TRule> {
  const { configservice } = await getClients();
  const rule = (await allRules([name]))[0];
  if (!rule) throw new ApiError(404, "RULE_NOT_FOUND", "The rule does not exist");
  const [summary] = await summariesOf([rule]);
  const params = paramsOf(rule);
  const [raw, recorder, counts, tags] = await Promise.all([
    resultsOf(name),
    recorderOf(),
    countsOf(),
    config(() => configservice.send(new ListTagsForResourceCommand({ ResourceArn: rule.ConfigRuleArn }))).catch(() => null),
  ]);
  const results: TRuleResult[] = await Promise.all(
    raw.map(async (e) => {
      const q = e.EvaluationResultIdentifier?.EvaluationResultQualifier;
      const type = q?.ResourceType ?? "";
      const id = q?.ResourceId ?? "";
      return {
        type,
        typeLabel: typeLabel(type),
        id,
        name: nameOf(type, id),
        compliance: (e.ComplianceType as TCompliance | undefined) ?? "INSUFFICIENT_DATA",
        time: iso(e.ResultRecordedTime),
        reason: e.Annotation || (await reasonOf(summary.identifier, type, id, params)),
        href: hrefOf(type, id),
      };
    }),
  );
  results.sort((a, b) => ORDER[a.compliance] - ORDER[b.compliance] || a.name.localeCompare(b.name));

  const known = rule.Source?.Owner === "AWS" ? ruleOf(summary.identifier) : null;
  const scopeTypes = rule.Scope?.ComplianceResourceTypes ?? [];
  const types = scopeTypes.length ? scopeTypes : (known?.types ?? []);
  const unrecorded = types.filter((t) => !(RECORDED_TYPES as readonly string[]).includes(t));
  const checks: TCheck[] = [];
  if (known && !known.answers) checks.push(check("Emulator", "fail", `The emulator gives ${summary.identifier} no answer: it stays INSUFFICIENT_DATA whatever your resources look like. Check it on AWS.`));
  else if (!known && rule.Source?.Owner === "AWS") checks.push(check("Emulator", "info", `The console doesn't know whether the emulator answers ${summary.identifier}.`));
  if (unrecorded.length) checks.push(check("Resource types", "fail", `The emulator doesn't record ${unrecorded.map((t) => typeLabel(t).toLowerCase()).join(", ")} resources: this rule has nothing to evaluate here. On AWS it would.`));
  else if (types.length) {
    const n = types.reduce((sum, t) => sum + (counts.find((c) => c.type === t)?.count ?? 0), 0);
    checks.push(
      n
        ? check("Resource types", "pass", `Checks ${types.map(typeLabel).join(" and ")}: ${n} recorded.`)
        : check("Resource types", "info", `Checks ${types.map(typeLabel).join(" and ")}, and none is recorded yet${recorder?.recording ? "" : ": the recorder is stopped"}.`),
    );
  } else checks.push(check("Resource types", "info", "Checks the account itself, not a resource."));
  if (!recorder) checks.push(check("Recorder", "fail", "No configuration recorder: set Config up before rules can see your resources."));
  else if (!recorder.recording) checks.push(check("Recorder", "info", "The recorder is stopped: new resources and changes aren't recorded. The emulator still evaluates what it has."));
  if (summary.lastError) checks.push(check("Evaluation", "fail", `The last evaluation failed: ${summary.lastError}.`));
  else if (summary.lastEvaluation) checks.push(check("Evaluation", "pass", `Last evaluated at ${utc(summary.lastEvaluation)}. Evaluate again after a change to see it here at once.`));
  else checks.push(check("Evaluation", "info", "Not evaluated yet: evaluate it."));
  const bad = results.filter((r) => r.compliance === "NON_COMPLIANT");
  const good = results.filter((r) => r.compliance === "COMPLIANT");
  if (results.length) checks.push(check("Results", bad.length ? "fail" : "pass", `${good.length} compliant, ${bad.length} non-compliant.`));

  const verdict = bad.length
    ? `${bad.length === 1 ? "One resource breaks" : `${bad.length} resources break`} this rule: ${bad
        .slice(0, 3)
        .map((r) => `${r.name}${r.reason ? ` (${r.reason.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase())})` : ""}`)
        .join(", ")}${bad.length > 3 ? ", and more" : ""}.`
    : good.length
      ? `Every evaluated resource follows this rule (${good.length}).`
      : (checks.find((c) => c.result === "fail")?.text ?? "No result yet: evaluate the rule.");

  const source = rule.Source?.SourceDetails?.[0];
  const trigger = rule.MaximumExecutionFrequency
    ? `Periodic (${rule.MaximumExecutionFrequency.replace(/_/g, " ").toLowerCase()})`
    : source?.MessageType === "ScheduledNotification"
      ? "Periodic"
      : "When a resource in scope changes";

  return {
    ...summary,
    description: rule.Description || known?.description || "",
    params: Object.entries(params).map(([key, value]) => ({ key, value })),
    scopeTypes,
    trigger,
    results,
    verdict,
    checks,
    tags: (tags?.Tags ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })),
  };
}
