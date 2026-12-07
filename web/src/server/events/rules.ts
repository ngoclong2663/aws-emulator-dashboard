import "server-only";

import { GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { DescribeEventBusCommand, DescribeRuleCommand, PutEventsCommand, TestEventPatternCommand, type Rule, type Target } from "@aws-sdk/client-eventbridge";
import { GetFunctionConfigurationCommand, GetPolicyCommand } from "@aws-sdk/client-lambda";
import { GetQueueAttributesCommand, GetQueueUrlCommand } from "@aws-sdk/client-sqs";

import type { TEventBody } from "@/features/events/schemas/events-schemas";
import type { TAccess, TBus, TInput, TInputKind, TMatch, TRule, TRuleDetails } from "@/features/events/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { accessOf, INVOKE_FUNCTION, SEND_TO_QUEUE } from "./access";
import { busesOf, events, order, rulesOf, targetsOf } from "./shared";

const HOUR_MS = 3_600_000;

const toRule = (bus: string, r: Rule): Omit<TRule, "targets"> => ({
  name: r.Name ?? "",
  bus,
  arn: r.Arn ?? "",
  description: r.Description || null,
  state: r.State ?? "",
  pattern: r.EventPattern || null,
  schedule: r.ScheduleExpression || null,
  managedBy: r.ManagedBy || null,
});

const byName = <T extends { name: string }>(a: T, b: T) => order(a.name, b.name);

export async function listBuses(): Promise<TBus[]> {
  const found = await busesOf();
  const rules = await Promise.all(found.map((b) => events(() => rulesOf(b.Name ?? ""))));
  return found
    .map((b, i) => ({ name: b.Name ?? "", arn: b.Arn ?? "", description: b.Description || null, ruleCount: rules[i].length, hasPolicy: Boolean(b.Policy), createdAt: b.CreationTime?.toISOString() ?? null }))
    .sort(byName);
}

/** Of one bus, or of all. */
export function listRules(bus: string | undefined): Promise<TRule[]> {
  return events(async () => {
    const buses = bus ? [bus] : (await busesOf()).map((b) => b.Name ?? "");
    const perBus = await Promise.all(
      buses.map(async (name) => {
        const rules = await rulesOf(name);
        return Promise.all(rules.map(async (r) => ({ ...toRule(name, r), targets: (await targetsOf(name, r.Name ?? "")).map((t) => t.Arn ?? "").sort(order) })));
      }),
    );
    return perBus.flat().sort((a, b) => order(a.bus, b.bus) || byName(a, b));
  });
}

const sumOf = (values: number[] | undefined) => (values ?? []).reduce((sum, v) => sum + v, 0);

/**
 * Deliveries that failed, or null when the emulator can't say. It holds 20,000 metrics: once full, it counts nothing
 * for a new rule, and no failure of a rule that only succeeded before (measured). So "0" needs every attempt to have succeeded.
 */
async function failedLastHour(bus: string, rule: string): Promise<number | null> {
  const { cloudwatch } = await getClients();
  const now = Date.now();
  const Dimensions = [
    { Name: "EventBusName", Value: bus },
    { Name: "RuleName", Value: rule },
  ];
  const metric = (Id: string, MetricName: string) => ({ Id, MetricStat: { Metric: { Namespace: "AWS/Events", MetricName, Dimensions }, Period: 60, Stat: "Sum" } });
  try {
    const out = await cloudwatch.send(
      new GetMetricDataCommand({
        StartTime: new Date(now - HOUR_MS),
        EndTime: new Date(now + 60_000),
        MetricDataQueries: [metric("failed", "FailedInvocations"), metric("attempts", "InvocationAttempts"), metric("successes", "SuccessfulInvocationAttempts")],
      }),
    );
    const total = (id: string) => sumOf(out.MetricDataResults?.find((r) => r.Id === id)?.Values);
    const [failed, attempts] = [total("failed"), total("attempts")];
    if (failed > 0) return failed;
    return attempts > 0 && attempts === total("successes") ? 0 : null;
  } catch {
    return null;
  }
}

/** A function's policy, or undefined when it has none: then nothing may call it. */
export async function functionPolicy(name: string): Promise<string | undefined> {
  const { lambda } = await getClients();
  await lambda.send(new GetFunctionConfigurationCommand({ FunctionName: name }));
  try {
    return (await lambda.send(new GetPolicyCommand({ FunctionName: name }))).Policy || undefined;
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "ResourceNotFoundException") return undefined;
    throw err;
  }
}

/** A queue, or a function without a version or alias, of the rule's own account and Region. Others can't be read here. */
async function queueAccess(arn: string | undefined, roleArn: string | undefined, ruleArn: string): Promise<TAccess> {
  const parts = (arn ?? "").split(":");
  const [, , service, region, accountId, name] = parts;
  const [, , , ruleRegion, ruleAccount] = ruleArn.split(":");
  const isQueue = service === "sqs" && Boolean(name);
  const isFunction = service === "lambda" && parts.length === 7 && name === "function" && Boolean(parts[6]);
  if ((!isQueue && !isFunction) || region !== ruleRegion || accountId !== ruleAccount) return null;
  // A role is used for queues only when given; a function is always called by the rule.
  if (roleArn && isQueue) return "unknown";
  try {
    if (isFunction) return accessOf(await functionPolicy(parts[6]), { resourceArn: arn ?? "", ruleArn, accountId, actions: INVOKE_FUNCTION });
    const { sqs } = await getClients();
    const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: name }));
    const { Attributes } = await sqs.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy"] }));
    return accessOf(Attributes?.Policy, { resourceArn: arn ?? "", ruleArn, accountId, actions: SEND_TO_QUEUE });
  } catch (err) {
    const { name: code } = (err ?? {}) as { name?: string };
    if (code === "QueueDoesNotExist" || code === "AWS.SimpleQueueService.NonExistentQueue" || code === "ResourceNotFoundException") return "missing";
    // A policy may deny the console itself.
    if (code === "AccessDenied" || code === "AccessDeniedException") return "unknown";
    throw err;
  }
}

const inputKind = (t: Target): TInputKind => (t.InputTransformer ? "transformer" : t.Input !== undefined ? "constant" : t.InputPath !== undefined ? "path" : "event");

export function getRule(bus: string, name: string): Promise<TRuleDetails> {
  return events(async () => {
    const { eventbridge } = await getClients();
    const r = await eventbridge.send(new DescribeRuleCommand({ EventBusName: bus, Name: name }));
    const [targets, failed] = await Promise.all([targetsOf(bus, name), failedLastHour(bus, name)]);
    const ruleArn = r.Arn ?? "";
    return {
      ...toRule(bus, r),
      roleArn: r.RoleArn || null,
      targets: await Promise.all(
        targets
          .sort((a, b) => order(a.Id ?? "", b.Id ?? ""))
          .map(async (t) => ({
            id: t.Id ?? "",
            arn: t.Arn ?? "",
            roleArn: t.RoleArn || null,
            input: inputKind(t),
            inputPath: t.InputPath ?? null,
            deadLetterArn: t.DeadLetterConfig?.Arn || null,
            deadLetterAccess: await queueAccess(t.DeadLetterConfig?.Arn, undefined, ruleArn),
            retryAttempts: t.RetryPolicy?.MaximumRetryAttempts ?? null,
            maxAgeSeconds: t.RetryPolicy?.MaximumEventAgeInSeconds ?? null,
            access: await queueAccess(t.Arn, t.RoleArn, ruleArn),
          })),
      ),
      failedLastHour: failed,
    };
  });
}

/** A constant, or a transformer's paths and template. */
export function getRuleInput(bus: string, rule: string, id: string): Promise<TInput> {
  return events(async () => {
    const target = (await targetsOf(bus, rule)).find((t) => t.Id === id);
    if (!target) throw new ApiError(404, "TARGET_NOT_FOUND", "The rule has no such target");
    const { Input, InputTransformer: t } = target;
    if (!t) return { input: Input ?? null };
    const paths = Object.entries(t.InputPathsMap ?? {}).sort(([a], [b]) => order(a, b));
    return { input: [...paths.map(([key, path]) => `${key}: ${path}`), t.InputTemplate ?? ""].join("\n") };
  });
}

const busArn = async (bus: string): Promise<string> => {
  const { eventbridge } = await getClients();
  return (await eventbridge.send(new DescribeEventBusCommand({ Name: bus }))).Arn ?? "";
};

/** Asks the emulator about each rule of the bus that has a pattern. Those AWS manages, such as an archive's, are left out. */
export function matchEvent(body: TEventBody): Promise<TMatch[]> {
  return events(async () => {
    const { eventbridge } = await getClients();
    const [, , , region, account] = (await busArn(body.bus)).split(":");
    const s = JSON.stringify;
    const time = `${new Date().toISOString().slice(0, 19)}Z`;
    // The detail goes in as it was written: parsing it would change large numbers.
    const event = `{"id":"00000000-0000-0000-0000-000000000000","account":${s(account)},"source":${s(body.source)},"time":${s(time)},"region":${s(region)},"resources":[],"detail-type":${s(body.detailType)},"detail":${body.detail}}`;
    const rules = (await rulesOf(body.bus)).filter((r) => r.EventPattern && !r.ManagedBy);
    const found = await Promise.all(
      rules.map(async (r): Promise<TMatch> => {
        const { Result } = await eventbridge.send(new TestEventPatternCommand({ EventPattern: r.EventPattern, Event: event }));
        const matches = Result === true;
        return { name: r.Name ?? "", state: r.State ?? "", matches, failedLastHour: matches ? await failedLastHour(body.bus, r.Name ?? "") : null };
      }),
    );
    return found.sort(byName);
  });
}

/** An unknown bus would get an event ID and lose the event, so it is looked up first. */
export function sendEvent(body: TEventBody): Promise<{ eventId: string }> {
  return events(async () => {
    const { eventbridge } = await getClients();
    await busArn(body.bus);
    const out = await eventbridge.send(new PutEventsCommand({ Entries: [{ EventBusName: body.bus, Source: body.source, DetailType: body.detailType, Detail: body.detail }] }));
    const entry = out.Entries?.[0];
    if (!entry?.EventId) throw new ApiError(400, "INVALID_EVENT", entry?.ErrorMessage ?? "The event was refused");
    return { eventId: entry.EventId };
  });
}
