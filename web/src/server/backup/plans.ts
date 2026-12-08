import "server-only";

import {
  CreateBackupPlanCommand,
  CreateBackupSelectionCommand,
  DeleteBackupPlanCommand,
  DeleteBackupSelectionCommand,
  GetBackupPlanCommand,
  GetBackupSelectionCommand,
  ListBackupPlansCommand,
  ListBackupSelectionsCommand,
  UpdateBackupPlanCommand,
  type BackupRuleInput,
} from "@aws-sdk/client-backup";

import type { TPlanBody, TSelectionBody } from "@/features/backup/schemas/backup-schemas";
import type { TCheck, TPlan, TPlanSummary, TResource, TRule, TSelection } from "@/features/backup/types";
import { getClients } from "@/server/emulator/clients";

import { listResources } from "./resources";
import { backup, check, iso } from "./shared";
import { listVaults } from "./vaults";

export async function listPlans(): Promise<TPlanSummary[]> {
  const { backup: client } = await getClients();
  const out: TPlanSummary[] = [];
  let NextToken: string | undefined;
  do {
    const page = await backup(() => client.send(new ListBackupPlansCommand({ NextToken })));
    for (const p of page.BackupPlansList ?? []) {
      const plan = await backup(() => client.send(new GetBackupPlanCommand({ BackupPlanId: p.BackupPlanId })));
      out.push({
        id: p.BackupPlanId ?? "",
        arn: p.BackupPlanArn ?? "",
        name: p.BackupPlanName ?? "",
        version: p.VersionId ?? "",
        created: iso(p.CreationDate),
        lastRun: iso(p.LastExecutionDate),
        ruleCount: plan.BackupPlan?.Rules?.length ?? 0,
      });
    }
    NextToken = page.NextToken;
  } while (NextToken);
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Resources a selection picks now: listed by ARN ("*" for all), or carrying one of its tags. */
export function matchesOf(resources: TResource[], arns: string[], tags: { key: string; value: string }[]): TResource[] {
  return resources.filter(
    (r) =>
      arns.some((a) => a === "*" || a === r.arn || (a.endsWith("*") && r.arn.startsWith(a.slice(0, -1)))) ||
      tags.some((t) => r.tags[t.key] !== undefined && (t.value === "" || r.tags[t.key] === t.value)),
  );
}

export async function getPlan(id: string): Promise<TPlan> {
  const { backup: client } = await getClients();
  const p = await backup(() => client.send(new GetBackupPlanCommand({ BackupPlanId: id })));
  const rules: TRule[] = (p.BackupPlan?.Rules ?? []).map((r) => ({
    name: r.RuleName ?? "",
    vault: r.TargetBackupVaultName ?? "",
    schedule: r.ScheduleExpression || null,
    startWindowMinutes: r.StartWindowMinutes ?? null,
    completionWindowMinutes: r.CompletionWindowMinutes ?? null,
    coldAfterDays: r.Lifecycle?.MoveToColdStorageAfterDays ?? null,
    deleteAfterDays: r.Lifecycle?.DeleteAfterDays ?? null,
  }));
  const ids = (await backup(() => client.send(new ListBackupSelectionsCommand({ BackupPlanId: id })))).BackupSelectionsList ?? [];
  const resources = ids.length ? await listResources() : [];
  const selections: TSelection[] = [];
  for (const s of ids) {
    const full = (await backup(() => client.send(new GetBackupSelectionCommand({ BackupPlanId: id, SelectionId: s.SelectionId })))).BackupSelection;
    const arns = full?.Resources ?? [];
    const tags = (full?.ListOfTags ?? []).map((t) => ({ key: t.ConditionKey ?? "", value: t.ConditionValue ?? "" }));
    selections.push({ id: s.SelectionId ?? "", name: s.SelectionName ?? "", roleArn: s.IamRoleArn ?? "", resources: arns, tags, matches: matchesOf(resources, arns, tags) });
  }
  const vaults = new Set((await listVaults()).map((v) => v.name));
  const checks: TCheck[] = [];
  for (const r of rules) {
    checks.push(
      vaults.has(r.vault)
        ? check("Vault", "pass", `Rule ${r.name} keeps its recovery points in ${r.vault}.`)
        : check("Vault", "fail", `Rule ${r.name} names vault ${r.vault}, which doesn't exist: the emulator accepted the plan, but AWS would fail every backup. Create the vault.`),
    );
    checks.push(
      r.schedule
        ? check("Schedule", "info", `${r.schedule} (UTC). The emulator never starts scheduled backups: choose Back up now on a resource to make a recovery point.`)
        : check("Schedule", "info", "No schedule: this rule backs up only on demand."),
    );
  }
  if (!selections.length) checks.push(check("Resources", "fail", "No resources are assigned: the plan backs up nothing. Assign resources by tag or by ARN."));
  for (const s of selections)
    checks.push(
      s.matches.length
        ? check("Resources", "pass", `${s.name} picks ${s.matches.length} ${s.matches.length === 1 ? "resource" : "resources"} now: ${s.matches.map((m) => m.name).join(", ")}.`)
        : check("Resources", "fail", `${s.name} picks no resource now: no resource ${s.tags.length ? `has the tag ${s.tags.map((t) => `${t.key}=${t.value}`).join(" or ")}` : "matches its ARNs"}.`),
    );
  return {
    id,
    arn: p.BackupPlanArn ?? "",
    name: p.BackupPlan?.BackupPlanName ?? "",
    version: p.VersionId ?? "",
    created: iso(p.CreationDate),
    lastRun: iso(p.LastExecutionDate),
    rules,
    selections,
    checks,
  };
}

export async function putPlan(b: TPlanBody): Promise<{ id: string }> {
  const { backup: client } = await getClients();
  const rule: BackupRuleInput = {
    RuleName: b.ruleName,
    TargetBackupVaultName: b.vault,
    ScheduleExpression: b.schedule || undefined,
    StartWindowMinutes: b.startWindowMinutes,
    CompletionWindowMinutes: b.completionWindowMinutes,
    Lifecycle: b.coldAfterDays || b.deleteAfterDays ? { MoveToColdStorageAfterDays: b.coldAfterDays || undefined, DeleteAfterDays: b.deleteAfterDays || undefined } : undefined,
  };
  const plan = { BackupPlanName: b.name, Rules: [rule] };
  if (b.id) {
    await backup(() => client.send(new UpdateBackupPlanCommand({ BackupPlanId: b.id, BackupPlan: plan })));
    return { id: b.id };
  }
  const r = await backup(() => client.send(new CreateBackupPlanCommand({ BackupPlan: plan })));
  return { id: r.BackupPlanId ?? "" };
}

/** Deletes the plan's resource assignments, then the plan. */
export async function deletePlan(id: string): Promise<void> {
  const { backup: client } = await getClients();
  const selections = (await backup(() => client.send(new ListBackupSelectionsCommand({ BackupPlanId: id })))).BackupSelectionsList ?? [];
  for (const s of selections) await backup(() => client.send(new DeleteBackupSelectionCommand({ BackupPlanId: id, SelectionId: s.SelectionId })));
  await backup(() => client.send(new DeleteBackupPlanCommand({ BackupPlanId: id })));
}

export async function putSelection(b: TSelectionBody): Promise<{ id: string }> {
  const { backup: client } = await getClients();
  const r = await backup(() =>
    client.send(
      new CreateBackupSelectionCommand({
        BackupPlanId: b.planId,
        BackupSelection: {
          SelectionName: b.name,
          IamRoleArn: b.roleArn,
          Resources: b.resources.length ? b.resources : undefined,
          ListOfTags: b.tagKey ? [{ ConditionType: "STRINGEQUALS", ConditionKey: b.tagKey, ConditionValue: b.tagValue }] : undefined,
        },
      }),
    ),
  );
  return { id: r.SelectionId ?? "" };
}

export async function deleteSelection(planId: string, id: string): Promise<void> {
  const { backup: client } = await getClients();
  await backup(() => client.send(new DeleteBackupSelectionCommand({ BackupPlanId: planId, SelectionId: id })));
}
