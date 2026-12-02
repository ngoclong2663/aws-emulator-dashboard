import "server-only";

import { DescribeLogStreamsCommand, GetLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { ListRuleNamesByTargetCommand } from "@aws-sdk/client-eventbridge";
import {
  GetFunctionConfigurationCommand,
  GetPolicyCommand,
  ListEventSourceMappingsCommand,
  ListFunctionsCommand,
  ListFunctionUrlConfigsCommand,
  type FunctionConfiguration,
} from "@aws-sdk/client-lambda";

import type { TEnvironment, TFunctionDetails, TFunctionSummary, TLogEvents, TMapping, TSourceTrigger } from "@/features/lambda/types";
import { accessOf, INVOKE_FUNCTION } from "@/server/events/access";
import { busesOf, order, pages } from "@/server/events/shared";
import { getClients } from "@/server/emulator/clients";

import { accountOf, permissions, ruleArn, runnable } from "./rules";
import { lambdaCall, markerPages } from "./shared";

const text = (value: string | undefined | null) => (value ? value : null);

/** The same fields from FunctionConfiguration and from the outputs that repeat it. */
export const toSummary = (c: Omit<FunctionConfiguration, never>): TFunctionSummary => ({
  name: c.FunctionName ?? "",
  arn: c.FunctionArn ?? "",
  runtime: text(c.Runtime),
  runnable: runnable(c.Runtime),
  handler: text(c.Handler),
  memoryMb: c.MemorySize ?? 128,
  timeoutSeconds: c.Timeout ?? 3,
  codeSize: c.CodeSize ?? 0,
  lastModified: text(c.LastModified),
  description: text(c.Description),
  packageType: c.PackageType ?? "Zip",
});

const byName = (a: { name: string }, b: { name: string }) => order(a.name, b.name);

export function listFunctions(): Promise<TFunctionSummary[]> {
  return lambdaCall(async () => {
    const { lambda } = await getClients();
    const all = await markerPages(async (Marker) => {
      const out = await lambda.send(new ListFunctionsCommand({ Marker }));
      return { items: out.Functions, next: out.NextMarker };
    });
    return all.map(toSummary).sort(byName);
  });
}

export async function configOf(name: string): Promise<FunctionConfiguration> {
  const { lambda } = await getClients();
  return lambdaCall(() => lambda.send(new GetFunctionConfigurationCommand({ FunctionName: name })));
}

const mappingsOf = (FunctionName: string | undefined, EventSourceArn: string | undefined): Promise<TMapping[]> =>
  lambdaCall(async () => {
    const { lambda } = await getClients();
    const all = await markerPages(async (Marker) => {
      const out = await lambda.send(new ListEventSourceMappingsCommand({ FunctionName, EventSourceArn, Marker }));
      return { items: out.EventSourceMappings, next: out.NextMarker };
    });
    return all.map((m) => ({
      uuid: m.UUID ?? "",
      sourceArn: text(m.EventSourceArn),
      functionArn: text(m.FunctionArn),
      state: text(m.State),
      batchSize: m.BatchSize ?? null,
      lastResult: text(m.LastProcessingResult),
    }));
  });

/** undefined: the function has no policy, so nothing else may call it. */
async function policyOf(name: string): Promise<string | undefined> {
  const { lambda } = await getClients();
  try {
    return (await lambda.send(new GetPolicyCommand({ FunctionName: name }))).Policy || undefined;
  } catch (err) {
    // The function exists (it was read first), so it has no policy.
    if ((err as { name?: string } | null)?.name === "ResourceNotFoundException") return undefined;
    throw err;
  }
}

export async function getFunction(name: string): Promise<TFunctionDetails> {
  const c = await configOf(name);
  const arn = c.FunctionArn ?? "";
  const policy = await policyOf(name);
  const mappings = (await mappingsOf(name, undefined)).sort((a, b) => order(a.sourceArn ?? "", b.sourceArn ?? "") || order(a.uuid, b.uuid));
  const { lambda, eventbridge } = await getClients();
  const urls = await lambdaCall(() =>
    markerPages(async (Marker) => {
      const out = await lambda.send(new ListFunctionUrlConfigsCommand({ FunctionName: name, Marker }));
      return { items: out.FunctionUrlConfigs, next: out.NextMarker };
    }),
  );
  const rules: TFunctionDetails["rules"] = [];
  for (const bus of await busesOf()) {
    const busName = bus.Name ?? "";
    const names = await pages(async (NextToken) => {
      const out = await eventbridge.send(new ListRuleNamesByTargetCommand({ TargetArn: arn, EventBusName: busName, NextToken }));
      return { items: out.RuleNames, next: out.NextToken };
    });
    for (const rule of names) {
      const ruleArnOf = ruleArn(arn, busName, rule);
      rules.push({
        bus: busName,
        name: rule,
        arn: ruleArnOf,
        access: accessOf(policy, { resourceArn: arn, ruleArn: ruleArnOf, accountId: accountOf(arn), actions: INVOKE_FUNCTION }) ?? "unknown",
      });
    }
  }
  return {
    ...toSummary(c),
    role: text(c.Role),
    state: text(c.State),
    stateReason: text(c.StateReason),
    lastUpdateStatus: text(c.LastUpdateStatus),
    environmentNames: Object.keys(c.Environment?.Variables ?? {}).sort(order),
    logGroup: c.LoggingConfig?.LogGroup || `/aws/lambda/${name}`,
    architectures: c.Architectures ?? [],
    mappings,
    rules: rules.sort((a, b) => order(a.bus, b.bus) || order(a.name, b.name)),
    urls: urls.map((u) => ({ url: u.FunctionUrl ?? "", authType: u.AuthType ?? "" })).sort((a, b) => order(a.url, b.url)),
    permissions: permissions(policy),
  };
}

/** Values may be secrets: only asked for on their own. */
export async function getEnvironment(name: string): Promise<TEnvironment> {
  const variables = (await configOf(name)).Environment?.Variables ?? {};
  return { variables: Object.fromEntries(Object.entries(variables).sort(([a], [b]) => order(a, b))) };
}

export async function getLog(name: string): Promise<TLogEvents> {
  const c = await configOf(name);
  const group = c.LoggingConfig?.LogGroup || `/aws/lambda/${name}`;
  const { logs } = await getClients();
  let stream: string | undefined;
  try {
    const out = await logs.send(new DescribeLogStreamsCommand({ logGroupName: group, orderBy: "LastEventTime", descending: true, limit: 1 }));
    stream = out.logStreams?.[0]?.logStreamName;
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "ResourceNotFoundException") return { group, exists: false, events: [] };
    throw err;
  }
  if (!stream) return { group, exists: true, events: [] };
  const out = await logs.send(new GetLogEventsCommand({ logGroupName: group, logStreamName: stream, startFromHead: false, limit: 100 }));
  return {
    group,
    exists: true,
    events: (out.events ?? []).map((e) => ({ time: new Date(e.timestamp ?? 0).toISOString(), message: (e.message ?? "").trimEnd() })),
  };
}

/** The functions a queue or a stream triggers. */
export async function listSourceTriggers(arn: string): Promise<TSourceTrigger[]> {
  const all = await mappingsOf(undefined, arn);
  return all
    .map((m) => ({ uuid: m.uuid, functionName: (m.functionArn ?? "").split(":").pop() ?? "", state: m.state, batchSize: m.batchSize }))
    .sort((a, b) => order(a.functionName, b.functionName) || order(a.uuid, b.uuid));
}
