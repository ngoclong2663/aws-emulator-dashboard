import "server-only";

import {
  type CompositeAlarm,
  DeleteAlarmsCommand,
  DescribeAlarmHistoryCommand,
  DescribeAlarmsCommand,
  type MetricAlarm,
  paginateDescribeAlarms,
  paginateListDashboards,
  PutMetricAlarmCommand,
  SetAlarmStateCommand,
} from "@aws-sdk/client-cloudwatch";

import type { TAlarmBody, TAlarmStateBody } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import type { TAlarm, TAlarmAction, TAlarmDetails, TAlarmState, TDashboard, THistoryItem, TWindowPoint } from "@/features/cloudwatch/types";
import type { TSubscription } from "@/features/sns/types";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";
import { getTopic } from "@/server/sns/topics";

import { pointsOf } from "./metrics";
import { cloudwatch, iso } from "./shared";

const HISTORY_MAX = 20;
const STATES: readonly TAlarmState[] = ["OK", "ALARM", "INSUFFICIENT_DATA"];
const stateOf = (s: string | undefined): TAlarmState => (STATES.includes(s as TAlarmState) ? (s as TAlarmState) : "INSUFFICIENT_DATA");

const COMPARE: Record<string, { text: string; test: (v: number, t: number) => boolean }> = {
  GreaterThanThreshold: { text: "greater than", test: (v, t) => v > t },
  GreaterThanOrEqualToThreshold: { text: "greater than or equal to", test: (v, t) => v >= t },
  LessThanThreshold: { text: "less than", test: (v, t) => v < t },
  LessThanOrEqualToThreshold: { text: "less than or equal to", test: (v, t) => v <= t },
};

function metricAlarmOf(a: MetricAlarm): TAlarm {
  const single = a.MetricName && a.Namespace && a.Period;
  return {
    name: a.AlarmName ?? "",
    arn: a.AlarmArn ?? "",
    kind: "metric",
    state: stateOf(a.StateValue),
    reason: a.StateReason ?? "",
    updatedAt: iso(a.StateUpdatedTimestamp),
    metric: single
      ? {
          namespace: a.Namespace ?? "",
          name: a.MetricName ?? "",
          dimensions: (a.Dimensions ?? []).map((d) => ({ name: d.Name ?? "", value: d.Value ?? "" })).sort((x, y) => order(x.name, y.name)),
          stat: a.Statistic ?? a.ExtendedStatistic ?? "Average",
          period: a.Period ?? 60,
        }
      : null,
    comparison: a.ComparisonOperator ?? null,
    threshold: a.Threshold ?? null,
    evaluationPeriods: a.EvaluationPeriods ?? null,
    datapointsToAlarm: a.DatapointsToAlarm ?? a.EvaluationPeriods ?? null,
    treatMissing: a.TreatMissingData ?? "missing",
    rule: null,
    actionsEnabled: a.ActionsEnabled !== false,
    alarmActions: a.AlarmActions ?? [],
    okActions: a.OKActions ?? [],
    insufficientActions: a.InsufficientDataActions ?? [],
  };
}

function compositeAlarmOf(a: CompositeAlarm): TAlarm {
  return {
    name: a.AlarmName ?? "",
    arn: a.AlarmArn ?? "",
    kind: "composite",
    state: stateOf(a.StateValue),
    reason: a.StateReason ?? "",
    updatedAt: iso(a.StateUpdatedTimestamp),
    metric: null,
    comparison: null,
    threshold: null,
    evaluationPeriods: null,
    datapointsToAlarm: null,
    treatMissing: null,
    rule: a.AlarmRule ?? "",
    actionsEnabled: a.ActionsEnabled !== false,
    alarmActions: a.AlarmActions ?? [],
    okActions: a.OKActions ?? [],
    insufficientActions: a.InsufficientDataActions ?? [],
  };
}

/** Every alarm, or the ones named; Auto Scaling reads them to find what runs its policies. */
export async function allAlarms(names?: string[]): Promise<TAlarm[]> {
  const { cloudwatch: client } = await getClients();
  const out: TAlarm[] = [];
  for await (const page of paginateDescribeAlarms({ client }, { AlarmTypes: ["MetricAlarm", "CompositeAlarm"], AlarmNames: names })) {
    out.push(...(page.MetricAlarms ?? []).map(metricAlarmOf), ...(page.CompositeAlarms ?? []).map(compositeAlarmOf));
  }
  return out.sort((a, b) => order(a.name, b.name));
}

export function listAlarms(): Promise<{ alarms: TAlarm[] }> {
  return cloudwatch(async () => ({ alarms: await allAlarms() }));
}

/** The alarms a composite rule names: ALARM("a"), OK(b) or an alarm's ARN. */
export function childrenOf(rule: string): string[] {
  const names = [...rule.matchAll(/\b(?:ALARM|OK|INSUFFICIENT_DATA)\s*\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/g)].map((m) => {
    const name = (m[1] ?? m[2] ?? m[3] ?? "").trim();
    const i = name.indexOf(":alarm:");
    return i >= 0 ? name.slice(i + 7) : name;
  });
  return [...new Set(names)];
}

function actionKind(arn: string): TAlarmAction["kind"] {
  if (arn.startsWith("arn:aws:automate:")) return "ec2";
  const service = arn.split(":")[2] ?? "";
  if (service === "sns" || service === "autoscaling" || service === "lambda") return service;
  return "other";
}

async function actionsOf(a: TAlarm): Promise<TAlarmAction[]> {
  const list: { arn: string; on: TAlarmState }[] = [
    ...a.alarmActions.map((arn) => ({ arn, on: "ALARM" as const })),
    ...a.okActions.map((arn) => ({ arn, on: "OK" as const })),
    ...a.insufficientActions.map((arn) => ({ arn, on: "INSUFFICIENT_DATA" as const })),
  ];
  const topics = new Map<string, Promise<TAlarmAction["topic"]>>();
  const topicOf = (arn: string) => {
    if (!topics.has(arn))
      topics.set(
        arn,
        getTopic(arn).then(
          (t) => ({ exists: true, subscriptions: t.subscriptions }),
          (err: unknown) => {
            if (err instanceof ApiError && err.code === "TOPIC_NOT_FOUND") return { exists: false, subscriptions: [] };
            throw err;
          },
        ),
      );
    return topics.get(arn) as Promise<TAlarmAction["topic"]>;
  };
  return Promise.all(
    list.map(async ({ arn, on }) => {
      const kind = actionKind(arn);
      return { arn, on, kind, name: arn.split(":").at(-1) ?? arn, topic: kind === "sns" ? await topicOf(arn) : null };
    }),
  );
}

const statText = (stat: string) => ({ Sum: "sum", Average: "average", Minimum: "minimum", Maximum: "maximum", SampleCount: "sample count" })[stat] ?? stat;

const MISSING_TEXT: Record<string, string> = {
  missing: "A period without data counts as missing: the alarm looks further back for datapoints, and goes to INSUFFICIENT_DATA when it finds none.",
  notBreaching: "A period without data counts as good (not breaching): a metric that stops reporting brings the alarm back to OK.",
  breaching: "A period without data counts as bad (breaching): a metric that stops reporting puts the alarm in ALARM.",
  ignore: "A period without data is ignored: the alarm keeps its state until data comes back.",
};

function subscriberName(s: TSubscription): string {
  const parts = s.endpoint.split(":");
  if (s.protocol === "sqs") return `queue ${parts[5] ?? s.endpoint}`;
  if (s.protocol === "lambda") return `function ${parts[6] ?? s.endpoint}`;
  return `${s.protocol} ${s.endpoint}`;
}

/** Whether each SNS action's message reaches anyone, in sentences. */
function deliveryText(actions: TAlarmAction[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const action of actions) {
    if (action.kind !== "sns" || !action.topic || seen.has(action.arn)) continue;
    seen.add(action.arn);
    const topic = action.name;
    if (!action.topic.exists) {
      out.push(`Topic ${topic} doesn't exist: the ${action.on} notification goes nowhere.`);
      continue;
    }
    const subs = action.topic.subscriptions;
    if (!subs.length) {
      out.push(`Topic ${topic} has no subscriptions: nobody gets the notification.`);
      continue;
    }
    for (const s of subs) {
      const who = subscriberName(s);
      if (s.pending) out.push(`The ${who} hasn't confirmed its subscription to ${topic}: it gets nothing until it does.`);
      else if (s.check?.access === "refused") out.push(`The ${who} refuses messages from ${topic}: ${s.protocol === "lambda" ? "the function has no permission for the topic" : "its queue policy doesn't let the topic send"}, so the notification is lost.`);
      else if (s.check?.access === "missing") out.push(`The ${who} subscribed to ${topic} doesn't exist: the notification is lost.`);
      else if (s.check?.key?.access === "aws-managed") out.push(`The ${who} is encrypted with an AWS managed key: the emulator delivers, but on AWS SNS can't use that key and the notification is lost.`);
      else if (s.check?.key && s.check.key.access !== "allowed" && s.check.key.access !== "unknown") out.push(`The ${who} is encrypted with a key SNS can't use: the notification is lost.`);
      else if (s.filterPolicy && s.filterPolicy !== "{}") out.push(`The ${who} has a filter policy: the alarm's message has no attributes, so a filter on attributes drops it.`);
      else if (s.check?.access === "allowed") out.push(`The ${who} gets the notification from topic ${topic}.`);
      else out.push(`The ${who} is subscribed to topic ${topic}.`);
    }
  }
  if (out.some((line) => line.includes("is lost")))
    out.push('The history\'s "Successfully executed action" means SNS took the message, not that every subscriber got it.');
  return out;
}

function explainOf(a: TAlarm, actions: TAlarmAction[], children: { name: string; state: TAlarmState | null }[]): string[] {
  const out: string[] = [];
  if (a.kind === "composite") {
    out.push(`The alarm is in ALARM while its rule is true: ${a.rule}.`);
    for (const c of children) out.push(c.state ? `${c.name} is in ${c.state}.` : `${c.name} doesn't exist: the rule treats it as never in any state.`);
  } else if (a.metric && a.comparison && a.threshold !== null) {
    const m = a.metric;
    const n = a.evaluationPeriods ?? 1;
    const d = a.datapointsToAlarm ?? n;
    const rule = `the ${statText(m.stat)} of ${m.name} is ${COMPARE[a.comparison]?.text ?? a.comparison} ${a.threshold}`;
    out.push(
      n === 1
        ? `The alarm goes to ALARM when ${rule} over one period of ${m.period} s, and back to OK when it isn't.`
        : d === 1
          ? `The alarm goes to ALARM when ${rule} in any of the last ${n} periods of ${m.period} s, and back to OK when it is in none.`
          : `The alarm goes to ALARM when ${rule} in ${d} of the last ${n} periods of ${m.period} s, and back to OK when fewer than ${d} are.`,
    );
    out.push(MISSING_TEXT[a.treatMissing ?? "missing"] ?? MISSING_TEXT.missing);
  } else {
    out.push("The alarm watches metric math: the console doesn't draw its window.");
    out.push(MISSING_TEXT[a.treatMissing ?? "missing"] ?? MISSING_TEXT.missing);
  }
  if (!a.actionsEnabled) out.push("Actions are disabled: a change of state notifies no one.");
  else if (!a.alarmActions.length) out.push("No action runs when the alarm goes to ALARM.");
  if (a.actionsEnabled) out.push(...deliveryText(actions));
  return out;
}

/** The last periods of the alarm's metric: enough to see the evaluation window and what came before. */
async function windowOf(a: TAlarm): Promise<TWindowPoint[] | null> {
  if (!a.metric || a.threshold === null || !a.comparison) return null;
  const periods = Math.max((a.evaluationPeriods ?? 1) + 10, 15);
  const test = COMPARE[a.comparison]?.test ?? (() => false);
  const threshold = a.threshold;
  const points = await pointsOf(a.metric, a.metric.period * periods);
  return points.map((p) => ({ ...p, breaching: test(p.v, threshold) }));
}

async function historyOf(name: string): Promise<THistoryItem[]> {
  const { cloudwatch: client } = await getClients();
  const out = await client.send(new DescribeAlarmHistoryCommand({ AlarmName: name, MaxRecords: HISTORY_MAX, ScanBy: "TimestampDescending" }));
  return (out.AlarmHistoryItems ?? []).map((h) => ({ at: iso(h.Timestamp), type: h.HistoryItemType ?? "", summary: h.HistorySummary ?? "" })).sort((x, y) => order(y.at ?? "", x.at ?? ""));
}

async function alarmNamed(name: string): Promise<TAlarm & { description: string }> {
  const { cloudwatch: client } = await getClients();
  const out = await client.send(new DescribeAlarmsCommand({ AlarmNames: [name], AlarmTypes: ["MetricAlarm", "CompositeAlarm"] }));
  const m = out.MetricAlarms?.[0];
  if (m) return { ...metricAlarmOf(m), description: m.AlarmDescription ?? "" };
  const c = out.CompositeAlarms?.[0];
  if (c) return { ...compositeAlarmOf(c), description: c.AlarmDescription ?? "" };
  throw new ApiError(404, "ALARM_NOT_FOUND", "The alarm does not exist");
}

export function getAlarm(name: string): Promise<TAlarmDetails> {
  return cloudwatch(async () => {
    const a = await alarmNamed(name);
    const childNames = a.rule ? childrenOf(a.rule) : [];
    const [window, actions, history, childAlarms] = await Promise.all([windowOf(a), actionsOf(a), historyOf(name), childNames.length ? allAlarms(childNames) : Promise.resolve([])]);
    const children = childNames.map((n) => ({ name: n, state: childAlarms.find((c) => c.name === n)?.state ?? null }));
    return { ...a, window, children, actions, history, explain: explainOf(a, actions, children) };
  });
}

export function setAlarmState(body: TAlarmStateBody): Promise<{ ok: true }> {
  return cloudwatch(async () => {
    await alarmNamed(body.name);
    const { cloudwatch: client } = await getClients();
    await client.send(new SetAlarmStateCommand({ AlarmName: body.name, StateValue: body.state, StateReason: body.reason }));
    return { ok: true as const };
  });
}

/** Creates or replaces a metric alarm; actions on INSUFFICIENT_DATA set elsewhere are kept. */
export function putAlarm(body: TAlarmBody): Promise<{ name: string }> {
  return cloudwatch(async () => {
    const { cloudwatch: client } = await getClients();
    const existing = (await client.send(new DescribeAlarmsCommand({ AlarmNames: [body.name], AlarmTypes: ["MetricAlarm", "CompositeAlarm"] }))) ?? {};
    if (existing.CompositeAlarms?.length) throw new ApiError(409, "ALARM_EXISTS", "A composite alarm has this name");
    const kept = existing.MetricAlarms?.[0];
    await client.send(
      new PutMetricAlarmCommand({
        AlarmName: body.name,
        AlarmDescription: body.description || undefined,
        Namespace: body.namespace,
        MetricName: body.metricName,
        Dimensions: body.dimensions.map((d) => ({ Name: d.name, Value: d.value })),
        Statistic: body.stat,
        Period: body.period,
        ComparisonOperator: body.comparison,
        Threshold: body.threshold,
        EvaluationPeriods: body.evaluationPeriods,
        DatapointsToAlarm: body.datapointsToAlarm,
        TreatMissingData: body.treatMissing,
        ActionsEnabled: kept?.ActionsEnabled ?? true,
        AlarmActions: body.alarmActions,
        OKActions: body.okActions,
        InsufficientDataActions: kept?.InsufficientDataActions ?? [],
      }),
    );
    return { name: body.name };
  });
}

export function deleteAlarm(name: string): Promise<void> {
  return cloudwatch(async () => {
    await alarmNamed(name);
    const { cloudwatch: client } = await getClients();
    await client.send(new DeleteAlarmsCommand({ AlarmNames: [name] }));
  });
}

export function listDashboards(): Promise<{ dashboards: TDashboard[] }> {
  return cloudwatch(async () => {
    const { cloudwatch: client } = await getClients();
    const out: TDashboard[] = [];
    for await (const page of paginateListDashboards({ client }, {})) out.push(...(page.DashboardEntries ?? []).map((d) => ({ name: d.DashboardName ?? "", size: d.Size ?? 0, modifiedAt: iso(d.LastModified) })));
    return { dashboards: out.sort((a, b) => order(a.name, b.name)) };
  });
}
