import "server-only";

import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import {
  DescribeExecutionCommand,
  DescribeStateMachineCommand,
  DescribeStateMachineForExecutionCommand,
  GetExecutionHistoryCommand,
  type HistoryEvent,
  RedriveExecutionCommand,
  SendTaskFailureCommand,
  SendTaskSuccessCommand,
  StartExecutionCommand,
  StartSyncExecutionCommand,
  StopExecutionCommand,
  TestStateCommand,
} from "@aws-sdk/client-sfn";

import type { TRedriveBody, TStartBody, TStopBody, TTestStateBody, TTokenBody } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import type { TExecution, TExecutionStatus, TStartResult, TStep, TTestStateResult } from "@/features/stepfunctions/types";
import { getClients } from "@/server/emulator/clients";

import { logGroupOf, roleNameOf } from "./machines";
import { explainExecution, findState, functionErrorOf, functionOf, stepsOf, type THistoryEvent } from "./rules";
import { iso, states } from "./shared";

const MAX_EVENTS = 2_000;
const MAX_TEXT = 32_768;
const cap = (s: string | undefined | null) => (s == null ? null : s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s);

function toEvent(e: HistoryEvent): THistoryEvent {
  const entry = Object.entries(e).find(([k, v]) => k.endsWith("EventDetails") && v && typeof v === "object");
  return {
    id: e.id ?? 0,
    previousId: e.previousEventId ?? null,
    type: e.type ?? "",
    timestamp: iso(e.timestamp),
    details: (entry?.[1] as Record<string, unknown>) ?? {},
  };
}

async function history(arn: string): Promise<THistoryEvent[]> {
  const { sfn } = await getClients();
  const out: THistoryEvent[] = [];
  let nextToken: string | undefined;
  do {
    const page = await states(() => sfn.send(new GetExecutionHistoryCommand({ executionArn: arn, maxResults: 1000, nextToken, includeExecutionData: true })));
    for (const e of page.events ?? []) out.push(toEvent(e));
    nextToken = page.nextToken;
  } while (nextToken && out.length < MAX_EVENTS);
  return out;
}

/** The function a task called, from its state in the definition. */
function functionOfState(definition: string | null, name: string): string | null {
  const raw = definition ? findState(definition, name) : null;
  if (!raw) return null;
  const resource = typeof raw.Resource === "string" ? raw.Resource : "";
  if (/^arn:aws:lambda:/.test(resource)) return functionOf(resource);
  const params = (raw.Parameters ?? raw.Arguments) as Record<string, unknown> | undefined;
  return resource.startsWith("arn:aws:states:::lambda:invoke") && typeof params?.FunctionName === "string" ? functionOf(params.FunctionName) : null;
}

/** The log lines of the function whose error failed the last task, around its last attempt. */
async function failedFunctionLog(definition: string | null, steps: TStep[]): Promise<string[]> {
  const step = [...steps].reverse().find((s) => s.attempts.some((a) => !a.ok && functionErrorOf(a.cause)));
  if (!step) return [];
  const fn = functionOfState(definition, step.name);
  const attempt = [...step.attempts].reverse().find((a) => !a.ok);
  if (!fn || !attempt?.started) return [];
  const { logs } = await getClients();
  const start = new Date(attempt.started).getTime() - 2_000;
  const end = new Date(attempt.ended ?? attempt.started).getTime() + 5_000;
  try {
    const res = await logs.send(new FilterLogEventsCommand({ logGroupName: `/aws/lambda/${fn}`, startTime: start, endTime: end, limit: 100 }));
    return (res.events ?? []).map((e) => (e.message ?? "").trimEnd()).filter(Boolean).slice(-20);
  } catch {
    return [];
  }
}

export async function getExecution(arn: string): Promise<TExecution> {
  const { sfn } = await getClients();
  const [e, events, machine] = await Promise.all([
    states(() => sfn.send(new DescribeExecutionCommand({ executionArn: arn }))),
    history(arn),
    sfn.send(new DescribeStateMachineForExecutionCommand({ executionArn: arn })).catch(() => null),
  ]);
  const status = (e.status as TExecutionStatus) ?? "RUNNING";
  const definition = machine?.definition ?? null;
  const { steps, waiting } = stepsOf(events, status);
  const start = iso(e.startDate);
  const stop = iso(e.stopDate);
  const ms = start && stop ? new Date(stop).getTime() - new Date(start).getTime() : null;
  const roleName = roleNameOf(machine?.roleArn ?? "");
  const { verdict, checks } = explainExecution({ status, error: e.error ?? null, cause: e.cause ?? null, definition, roleName, steps, waiting, ms, redriveCount: e.redriveCount ?? 0 });
  const log = status === "FAILED" ? await failedFunctionLog(definition, steps) : [];
  return {
    arn: e.executionArn ?? arn,
    name: e.name ?? "",
    machineArn: e.stateMachineArn ?? "",
    machineName: (e.stateMachineArn ?? "").split(":").at(-1) ?? "",
    status,
    start,
    stop,
    ms,
    input: cap(e.input),
    output: cap(e.output),
    error: e.error ?? null,
    cause: cap(e.cause),
    redriveCount: e.redriveCount ?? 0,
    redrivable: e.redriveStatus === "REDRIVABLE",
    steps: steps.map((s) => ({ ...s, input: cap(s.input), output: cap(s.output) })),
    events: events.length,
    waiting,
    verdict,
    checks,
    log,
  };
}

/** An Express run's events from its log group, as "TaskStateEntered Double" lines. */
async function expressLog(logGroupArn: string | undefined, executionArn: string, since: number): Promise<string[]> {
  const group = logGroupOf(logGroupArn);
  if (!group) return [];
  const { logs } = await getClients();
  for (let i = 0; i < 4; i++) {
    try {
      const res = await logs.send(new FilterLogEventsCommand({ logGroupName: group, startTime: since - 2_000, limit: 1000 }));
      const lines = (res.events ?? []).flatMap((ev) => {
        try {
          const m = JSON.parse(ev.message ?? "") as { type?: string; execution_arn?: string; details?: { name?: string; error?: string } };
          if (m.execution_arn !== executionArn) return [];
          return [[m.type, m.details?.name, m.details?.error].filter(Boolean).join(" ")];
        } catch {
          return [];
        }
      });
      if (lines.length) return lines;
    } catch {
      return [];
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return [];
}

export async function startExecution(b: TStartBody): Promise<TStartResult> {
  const { sfn } = await getClients();
  const m = await states(() => sfn.send(new DescribeStateMachineCommand({ stateMachineArn: b.arn })));
  if (m.type === "EXPRESS") {
    const since = Date.now();
    const r = await states(() => sfn.send(new StartSyncExecutionCommand({ stateMachineArn: b.arn, input: b.input, name: b.name })));
    const start = iso(r.startDate);
    const stop = iso(r.stopDate);
    return {
      arn: r.executionArn ?? "",
      sync: true,
      status: (r.status as TExecutionStatus) ?? null,
      output: cap(r.output),
      error: r.error ?? null,
      cause: cap(r.cause),
      ms: start && stop ? new Date(stop).getTime() - new Date(start).getTime() : null,
      log: m.loggingConfiguration?.level && m.loggingConfiguration.level !== "OFF" ? await expressLog(m.loggingConfiguration.destinations?.[0]?.cloudWatchLogsLogGroup?.logGroupArn, r.executionArn ?? "", since) : [],
    };
  }
  const r = await states(() => sfn.send(new StartExecutionCommand({ stateMachineArn: b.arn, input: b.input, name: b.name })));
  return { arn: r.executionArn ?? "", sync: false, status: "RUNNING", output: null, error: null, cause: null, ms: null, log: [] };
}

export async function stopExecution(b: TStopBody): Promise<void> {
  const { sfn } = await getClients();
  await states(() => sfn.send(new StopExecutionCommand({ executionArn: b.arn, error: b.error || undefined, cause: b.cause || undefined })));
}

export async function redriveExecution(b: TRedriveBody): Promise<void> {
  const { sfn } = await getClients();
  await states(() => sfn.send(new RedriveExecutionCommand({ executionArn: b.arn })));
}

export async function sendToken(b: TTokenBody): Promise<void> {
  const { sfn } = await getClients();
  if (b.outcome === "success") await states(() => sfn.send(new SendTaskSuccessCommand({ taskToken: b.token, output: b.output })));
  else await states(() => sfn.send(new SendTaskFailureCommand({ taskToken: b.token, error: b.error || undefined, cause: b.cause || undefined })));
}

export async function testState(b: TTestStateBody): Promise<TTestStateResult> {
  const { sfn } = await getClients();
  const r = await states(() => sfn.send(new TestStateCommand({ definition: b.state, input: b.input, roleArn: b.roleArn })));
  return { status: r.status ?? "", output: cap(r.output), error: r.error ?? null, cause: cap(r.cause), nextState: r.nextState ?? null };
}
