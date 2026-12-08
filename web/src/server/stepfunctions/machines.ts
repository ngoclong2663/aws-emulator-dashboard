import "server-only";

import { GetRoleCommand, SimulatePrincipalPolicyCommand } from "@aws-sdk/client-iam";
import {
  DescribeStateMachineAliasCommand,
  DescribeStateMachineCommand,
  ListExecutionsCommand,
  ListStateMachineAliasesCommand,
  ListStateMachinesCommand,
  ListStateMachineVersionsCommand,
  ListTagsForResourceCommand,
} from "@aws-sdk/client-sfn";

import type { TDecision, TExecutionStatus, TMachine, TMachineSummary, TMachineType, TRoleCheck, TStateInfo } from "@/features/stepfunctions/types";
import { getClients } from "@/server/emulator/clients";

import { parseDefinition, type TNeed } from "./rules";
import { arnParts, iso, states } from "./shared";

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);

export async function listMachines(): Promise<TMachineSummary[]> {
  const { sfn } = await getClients();
  const out: TMachineSummary[] = [];
  let nextToken: string | undefined;
  do {
    const page = await states(() => sfn.send(new ListStateMachinesCommand({ maxResults: 1000, nextToken })));
    for (const m of page.stateMachines ?? []) out.push({ arn: m.stateMachineArn ?? "", name: m.name ?? "", type: (m.type as TMachineType) ?? "STANDARD", created: iso(m.creationDate) });
    nextToken = page.nextToken;
  } while (nextToken && out.length < 5_000);
  return out.sort(byName);
}

export const roleNameOf = (arn: string) => arn.split("/").at(-1) ?? arn;

/** Whether the role may do each thing the tasks need, grouped by action and resource. */
export async function roleChecks(roleArn: string, tasks: { state: string; needs: TNeed[] }[]): Promise<{ exists: boolean; checks: TRoleCheck[] }> {
  const { iam } = await getClients();
  try {
    await iam.send(new GetRoleCommand({ RoleName: roleNameOf(roleArn) }));
  } catch (err) {
    if ((err as { name?: string }).name === "NoSuchEntityException") return { exists: false, checks: [] };
    throw err;
  }
  const wanted = new Map<string, TRoleCheck>();
  for (const t of tasks)
    for (const n of t.needs) {
      const key = `${n.action} ${n.resource}`;
      const have = wanted.get(key);
      if (have) {
        if (!have.states.includes(t.state)) have.states.push(t.state);
      } else wanted.set(key, { action: n.action, resource: n.resource, decision: "implicitDeny", states: [t.state] });
    }
  const byResource = new Map<string, TRoleCheck[]>();
  for (const c of wanted.values()) byResource.set(c.resource, [...(byResource.get(c.resource) ?? []), c]);
  await Promise.all(
    [...byResource.entries()].map(async ([resource, checks]) => {
      const res = await iam.send(new SimulatePrincipalPolicyCommand({ PolicySourceArn: roleArn, ActionNames: checks.map((c) => c.action), ResourceArns: [resource] }));
      for (const r of res.EvaluationResults ?? []) {
        const c = checks.find((x) => x.action === r.EvalActionName);
        if (c) c.decision = (r.EvalDecision as TDecision) ?? "implicitDeny";
      }
    }),
  );
  return { exists: true, checks: [...wanted.values()].sort((a, b) => a.action.localeCompare(b.action) || a.resource.localeCompare(b.resource)) };
}

/** "my-group" from a log group ARN (with or without its ":*"). */
export const logGroupOf = (arn: string | undefined) => (arn ? (/:log-group:([^:]+)/.exec(arn)?.[1] ?? null) : null);

export async function getMachine(arn: string): Promise<TMachine> {
  const { sfn } = await getClients();
  const m = await states(() => sfn.send(new DescribeStateMachineCommand({ stateMachineArn: arn })));
  const { region, account } = arnParts(m.stateMachineArn ?? arn);
  const type = (m.type as TMachineType) ?? "STANDARD";
  let invalid: string | null = null;
  let parsed: ReturnType<typeof parseDefinition> = { startAt: "", timeoutSeconds: null, states: [] as TStateInfo[], tasks: [] };
  try {
    parsed = parseDefinition(m.definition ?? "", region, account);
  } catch (e) {
    invalid = (e as Error).message;
  }
  const [role, executions, versions, aliases, tags] = await Promise.all([
    roleChecks(m.roleArn ?? "", parsed.tasks),
    type === "STANDARD"
      ? states(() => sfn.send(new ListExecutionsCommand({ stateMachineArn: arn, maxResults: 50 }))).then((r) => r.executions ?? [])
      : Promise.resolve([]),
    sfn
      .send(new ListStateMachineVersionsCommand({ stateMachineArn: arn, maxResults: 50 }))
      .then((r) => r.stateMachineVersions ?? [])
      .catch(() => []),
    sfn
      .send(new ListStateMachineAliasesCommand({ stateMachineArn: arn, maxResults: 50 }))
      .then((r) => r.stateMachineAliases ?? [])
      .catch(() => []),
    sfn
      .send(new ListTagsForResourceCommand({ resourceArn: arn }))
      .then((r) => r.tags ?? [])
      .catch(() => []),
  ]);
  const aliasDetails = await Promise.all(
    aliases.slice(0, 20).map((a) =>
      sfn
        .send(new DescribeStateMachineAliasCommand({ stateMachineAliasArn: a.stateMachineAliasArn }))
        .then((d) => ({
          name: d.name ?? (a.stateMachineAliasArn ?? "").split(":").at(-1) ?? "",
          arn: a.stateMachineAliasArn ?? "",
          routes: (d.routingConfiguration ?? []).map((r) => ({ version: (r.stateMachineVersionArn ?? "").split(":").at(-1) ?? "", weight: r.weight ?? 0 })),
        }))
        .catch(() => ({ name: (a.stateMachineAliasArn ?? "").split(":").at(-1) ?? "", arn: a.stateMachineAliasArn ?? "", routes: [] })),
    ),
  );
  const logging = m.loggingConfiguration;
  return {
    arn: m.stateMachineArn ?? arn,
    name: m.name ?? "",
    type,
    status: m.status ?? "ACTIVE",
    created: iso(m.creationDate),
    description: m.description ?? "",
    roleArn: m.roleArn ?? "",
    roleName: roleNameOf(m.roleArn ?? ""),
    roleExists: role.exists,
    definition: prettyJson(m.definition ?? ""),
    invalid,
    startAt: parsed.startAt,
    timeoutSeconds: parsed.timeoutSeconds,
    states: parsed.states,
    role: role.checks,
    logging: {
      level: logging?.level ?? "OFF",
      includeExecutionData: logging?.includeExecutionData ?? false,
      logGroup: logGroupOf(logging?.destinations?.[0]?.cloudWatchLogsLogGroup?.logGroupArn),
    },
    executions: executions
      .map((e) => ({ arn: e.executionArn ?? "", name: e.name ?? "", status: (e.status as TExecutionStatus) ?? "RUNNING", start: iso(e.startDate), stop: iso(e.stopDate), redriveCount: e.redriveCount ?? 0 }))
      .sort((a, b) => (b.start ?? "").localeCompare(a.start ?? "") || a.name.localeCompare(b.name)),
    versions: versions
      .map((v) => ({ arn: v.stateMachineVersionArn ?? "", version: (v.stateMachineVersionArn ?? "").split(":").at(-1) ?? "", created: iso(v.creationDate) }))
      .sort((a, b) => Number(b.version) - Number(a.version)),
    aliases: aliasDetails.sort(byName),
    tags: tags.map((t) => ({ key: t.key ?? "", value: t.value ?? "" })).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

/** The definition indented by two spaces, or as it came when it isn't JSON. */
export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
