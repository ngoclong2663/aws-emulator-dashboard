import "server-only";

import {
  DeleteMetricFilterCommand,
  DeleteRetentionPolicyCommand,
  DescribeLogStreamsCommand,
  DescribeMetricFiltersCommand,
  DescribeSubscriptionFiltersCommand,
  FilterLogEventsCommand,
  GetLogEventsCommand,
  GetQueryResultsCommand,
  type LogGroup,
  paginateDescribeLogGroups,
  paginateDescribeMetricFilters,
  PutMetricFilterCommand,
  PutRetentionPolicyCommand,
  StartQueryCommand,
} from "@aws-sdk/client-cloudwatch-logs";

import type { TInsightsBody, TMetricFilterBody, TRetentionBody, TSearchBody } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import type { TInsightsResult, TLogEvent, TLogGroup, TLogGroupDetails, TMetricFilter } from "@/features/cloudwatch/types";
import { logs } from "@/server/cloudwatch/shared";
import { getClients } from "@/server/emulator/clients";
import { order } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";
import { collect, sleep } from "@/server/vpc/shared";

const EVENTS_MAX = 100;
const SEARCH_READ_MAX = 1000;
const SEARCH_SHOW_MAX = 200;
const STREAMS_MAX = 50;
const INSIGHTS_WAIT_MS = 6000;

const at = (ms: number | undefined) => (ms === undefined ? null : new Date(ms).toISOString());

function groupOf(g: LogGroup): TLogGroup {
  return {
    name: g.logGroupName ?? "",
    arn: (g.arn ?? "").replace(/:\*$/, ""),
    retentionDays: g.retentionInDays ?? null,
    storedBytes: g.storedBytes ?? 0,
    createdAt: at(g.creationTime),
    kmsKeyId: g.kmsKeyId || null,
    metricFilters: g.metricFilterCount ?? 0,
  };
}

export function listGroups(): Promise<{ groups: TLogGroup[] }> {
  return logs(async () => {
    const { logs: client } = await getClients();
    const groups = await collect(paginateDescribeLogGroups({ client }, {}), (p) => p.logGroups);
    return { groups: groups.map(groupOf).sort((a, b) => order(a.name, b.name)) };
  });
}

async function groupNamed(name: string): Promise<TLogGroup> {
  const { logs: client } = await getClients();
  const found = (await collect(paginateDescribeLogGroups({ client }, { logGroupNamePrefix: name }), (p) => p.logGroups)).find((g) => g.logGroupName === name);
  if (!found) throw new ApiError(404, "LOG_GROUP_NOT_FOUND", "The log group does not exist");
  return groupOf(found);
}

export function getGroup(name: string): Promise<TLogGroupDetails> {
  return logs(async () => {
    const group = await groupNamed(name);
    const { logs: client } = await getClients();
    const [filters, subs, streams] = await Promise.all([
      collect(paginateDescribeMetricFilters({ client }, { logGroupName: name }), (p) => p.metricFilters),
      client.send(new DescribeSubscriptionFiltersCommand({ logGroupName: name })).then((o) => o.subscriptionFilters ?? []),
      client.send(new DescribeLogStreamsCommand({ logGroupName: name, orderBy: "LastEventTime", descending: true, limit: STREAMS_MAX })).then((o) => o.logStreams ?? []),
    ]);
    const metricFilterList: TMetricFilter[] = filters
      .map((f) => {
        const t = f.metricTransformations?.[0];
        return { name: f.filterName ?? "", pattern: f.filterPattern ?? "", namespace: t?.metricNamespace ?? "", metricName: t?.metricName ?? "", value: t?.metricValue ?? "", defaultValue: t?.defaultValue ?? null };
      })
      .sort((a, b) => order(a.name, b.name));
    return {
      ...group,
      metricFilters: metricFilterList.length,
      metricFilterList,
      subscriptionFilters: subs.map((s) => ({ name: s.filterName ?? "", pattern: s.filterPattern ?? "", destination: s.destinationArn ?? "" })).sort((a, b) => order(a.name, b.name)),
      streams: streams
        .map((s) => ({ name: s.logStreamName ?? "", firstEventAt: at(s.firstEventTimestamp), lastEventAt: at(s.lastEventTimestamp ?? s.lastIngestionTime) }))
        .sort((a, b) => order(b.lastEventAt ?? "", a.lastEventAt ?? "") || order(a.name, b.name)),
    };
  });
}

/** A stream's latest events, newest first. */
export function streamEvents(group: string, stream: string): Promise<{ events: TLogEvent[] }> {
  return logs(async () => {
    const { logs: client } = await getClients();
    const out = await client.send(new GetLogEventsCommand({ logGroupName: group, logStreamName: stream, startFromHead: false, limit: EVENTS_MAX }));
    const events = (out.events ?? []).map((e) => ({ t: at(e.timestamp) ?? "", message: e.message ?? "", stream }));
    return { events: events.sort((a, b) => order(b.t, a.t)) };
  });
}

/** The lines of a group matching a filter pattern; up to 200 shown, newest first. */
export function search(body: TSearchBody): Promise<{ events: TLogEvent[]; matched: number; truncated: boolean }> {
  return logs(async () => {
    await groupNamed(body.group);
    const { logs: client } = await getClients();
    const startTime = Date.now() - body.minutes * 60_000;
    const found: TLogEvent[] = [];
    let token: string | undefined;
    do {
      const out = await client.send(new FilterLogEventsCommand({ logGroupName: body.group, filterPattern: body.pattern || undefined, startTime, nextToken: token, limit: 500 }));
      found.push(...(out.events ?? []).map((e) => ({ t: at(e.timestamp) ?? "", message: e.message ?? "", stream: e.logStreamName ?? null })));
      token = out.nextToken && out.events?.length ? out.nextToken : undefined;
    } while (token && found.length < SEARCH_READ_MAX);
    found.sort((a, b) => order(b.t, a.t));
    return { events: found.slice(0, SEARCH_SHOW_MAX), matched: found.length, truncated: Boolean(token) || found.length > SEARCH_SHOW_MAX };
  });
}

/** Runs a Logs Insights query, waiting a few seconds for it to finish. */
export function insights(body: TInsightsBody): Promise<TInsightsResult> {
  return logs(async () => {
    const { logs: client } = await getClients();
    const end = Math.floor(Date.now() / 1000);
    const { queryId = "" } = await client.send(new StartQueryCommand({ logGroupNames: body.groups, queryString: body.query, startTime: end - body.minutes * 60, endTime: end + 60 }));
    const deadline = Date.now() + INSIGHTS_WAIT_MS;
    for (;;) {
      const out = await client.send(new GetQueryResultsCommand({ queryId }));
      const status = out.status ?? "Unknown";
      if (status === "Failed" || status === "Cancelled" || status === "Timeout") throw new ApiError(400, "INVALID_PATTERN", `The query ${status === "Failed" ? "failed" : status === "Cancelled" ? "was cancelled" : "timed out"}`, { queryId });
      if (status === "Complete") {
        const results = out.results ?? [];
        const fields: string[] = [];
        for (const row of results) for (const f of row) if (f.field && f.field !== "@ptr" && !fields.includes(f.field)) fields.push(f.field);
        const rows = results.map((row) => fields.map((name) => row.find((f) => f.field === name)?.value ?? ""));
        return { queryId, status, fields, rows, matched: out.statistics?.recordsMatched ?? null, scanned: out.statistics?.recordsScanned ?? null };
      }
      if (Date.now() > deadline) throw new ApiError(504, "QUERY_TIMEOUT", "The query is still running", { queryId });
      await sleep(250);
    }
  });
}

export function putMetricFilter(body: TMetricFilterBody): Promise<{ name: string }> {
  return logs(async () => {
    await groupNamed(body.group);
    const { logs: client } = await getClients();
    await client.send(
      new PutMetricFilterCommand({
        logGroupName: body.group,
        filterName: body.name,
        filterPattern: body.pattern,
        metricTransformations: [{ metricNamespace: body.namespace, metricName: body.metricName, metricValue: body.value, defaultValue: body.defaultValue }],
      }),
    );
    return { name: body.name };
  });
}

export function deleteMetricFilter(group: string, name: string): Promise<void> {
  return logs(async () => {
    const { logs: client } = await getClients();
    const out = await client.send(new DescribeMetricFiltersCommand({ logGroupName: group, filterNamePrefix: name }));
    if (!out.metricFilters?.some((f) => f.filterName === name)) throw new ApiError(404, "METRIC_FILTER_NOT_FOUND", "The metric filter does not exist");
    await client.send(new DeleteMetricFilterCommand({ logGroupName: group, filterName: name }));
  });
}

export function setRetention(body: TRetentionBody): Promise<{ retentionDays: number | null }> {
  return logs(async () => {
    await groupNamed(body.group);
    const { logs: client } = await getClients();
    if (body.days === null) await client.send(new DeleteRetentionPolicyCommand({ logGroupName: body.group }));
    else await client.send(new PutRetentionPolicyCommand({ logGroupName: body.group, retentionInDays: body.days }));
    return { retentionDays: body.days };
  });
}
