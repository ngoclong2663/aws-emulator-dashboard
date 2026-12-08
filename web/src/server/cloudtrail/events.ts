import "server-only";

import { type Event as TrailEvent, type LookupAttribute, LookupEventsCommand } from "@aws-sdk/client-cloudtrail";

import type { TEventsQuery } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import type { TCheck, TEvent, TEventPage, TEventResource, TEventSummary } from "@/features/cloudtrail/types";
import { hrefOf } from "@/features/tags/lib/labels";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { check, eventSourceOf, iso, serviceOf, trail, utc } from "./shared";

type TRecord = {
  eventTime?: string;
  eventName?: string;
  eventSource?: string;
  awsRegion?: string;
  sourceIPAddress?: string | null;
  userAgent?: string;
  userIdentity?: { type?: string; arn?: string; userName?: string; accessKeyId?: string; invokedBy?: string };
  requestParameters?: Record<string, unknown> | null;
  responseElements?: Record<string, unknown> | null;
  readOnly?: boolean;
  eventCategory?: string;
  errorCode?: string;
  errorMessage?: string;
};

const EMULATOR_USER = "emulator";
/** How many events one page of the history may read to find its matches. */
const SCAN_LIMIT = 500;

const str = (v: unknown) => (typeof v === "string" && v ? v : null);

function recordOf(e: TrailEvent): TRecord {
  try {
    return JSON.parse(e.CloudTrailEvent ?? "{}") as TRecord;
  } catch {
    return {};
  }
}

/** "ana" for a user, "p25-op/ana" for an assumed role's session, the service for a service. */
export function userOf(r: TRecord, fallback?: string): { user: string; type: string } {
  const id = r.userIdentity ?? {};
  const type = id.type ?? "";
  if (type === "AssumedRole" && id.arn) return { user: id.arn.split(":assumed-role/")[1] ?? id.arn, type };
  if (type === "Root") return { user: "root", type };
  if (type === "AWSService") return { user: id.invokedBy ?? "an AWS service", type };
  return { user: id.userName ?? fallback ?? id.arn ?? "unknown", type: type || "IAMUser" };
}

const isInternal = (r: TRecord) => /aws-sdk-rust/.test(r.userAgent ?? "") && /os\/linux/.test(r.userAgent ?? "");

const tagged = (service: string, type: string, id: string, arn = "") => hrefOf({ service, type, id, arn, vpcId: null });

/** What the call acted on: the event's own resources first, then its request parameters. */
export function resourceOf(e: TrailEvent | null, r: TRecord): TEventResource | null {
  const own = e?.Resources?.find((x) => x.ResourceName);
  if (own?.ResourceName) {
    const type = own.ResourceType ?? "";
    const name = own.ResourceName;
    const href = type === "AWS::CloudTrail::Trail" ? `/cloudtrail/trail?name=${encodeURIComponent(name.split("/").pop() ?? name)}` : null;
    return { type: type.replace(/^AWS::/, "").replace("::", " "), name, href };
  }
  const p = { ...(r.responseElements ?? {}), ...(r.requestParameters ?? {}) } as Record<string, unknown>;
  const source = r.eventSource ?? "";
  const bucket = str(p.bucketName);
  if (bucket) return { type: "S3 bucket", name: bucket, href: tagged("s3", "bucket", bucket) };
  const queue = str(p.queueName) ?? str(p.queueUrl)?.split("/").pop() ?? null;
  if (queue) return { type: "SQS queue", name: queue, href: tagged("sqs", "queue", queue) };
  const table = str(p.tableName);
  if (table) return { type: "DynamoDB table", name: table, href: tagged("dynamodb", "table", table) };
  const fn = str(p.functionName);
  if (fn) {
    const name = fn.split(":").length > 6 ? fn.split(":")[6] : fn;
    return { type: "Lambda function", name, href: tagged("lambda", "function", name) };
  }
  if (source.startsWith("iam.")) {
    const role = str(p.roleName);
    if (role) return { type: "IAM role", name: role, href: tagged("iam", "role", role) };
    const user = str(p.userName);
    if (user) return { type: "IAM user", name: user, href: tagged("iam", "user", user) };
    const policy = str(p.policyArn) ?? str(p.policyName);
    if (policy) return { type: "IAM policy", name: policy, href: null };
  }
  const topic = str(p.topicArn);
  if (topic) return { type: "SNS topic", name: topic.split(":").pop() ?? topic, href: tagged("sns", "topic", topic.split(":").pop() ?? topic, topic) };
  if (source.startsWith("cloudtrail.")) {
    const name = str(p.name) ?? str(p.trailName);
    if (name) return { type: "CloudTrail trail", name: name.split("/").pop() ?? name, href: `/cloudtrail/trail?name=${encodeURIComponent(name.split("/").pop() ?? name)}` };
  }
  if (source.startsWith("config.")) {
    const rule = str(p.configRuleName) ?? str((p.configRule as Record<string, unknown> | undefined)?.configRuleName);
    if (rule) return { type: "Config rule", name: rule, href: `/config/rule?name=${encodeURIComponent(rule)}` };
  }
  const machine = str(p.stateMachineArn);
  if (machine) return { type: "State machine", name: machine.split(":").pop() ?? machine, href: `/stepfunctions/machine?arn=${encodeURIComponent(machine)}` };
  const group = str(p.groupId);
  if (group) return { type: "Security group", name: group, href: null };
  const instance = str(p.instanceId);
  if (instance) return { type: "EC2 instance", name: instance, href: tagged("ec2", "instance", instance) };
  const secret = str(p.secretId) ?? str(p.name && source.startsWith("secretsmanager.") ? p.name : null);
  if (secret) return { type: "Secret", name: secret, href: null };
  const parameter = source.startsWith("ssm.") ? str(p.name) : null;
  if (parameter) return { type: "Parameter", name: parameter, href: tagged("ssm", "parameter", parameter) };
  return null;
}

export function summaryOf(e: TrailEvent): TEventSummary {
  const r = recordOf(e);
  const { user, type } = userOf(r, e.Username);
  const source = r.eventSource ?? e.EventSource ?? "";
  return {
    id: e.EventId ?? "",
    time: iso(e.EventTime) ?? r.eventTime ?? null,
    name: e.EventName ?? r.eventName ?? "",
    source,
    service: serviceOf(source),
    user,
    userType: type,
    readOnly: r.readOnly ?? e.ReadOnly === "true",
    category: r.eventCategory ?? "Management",
    error: r.errorCode ?? null,
    errorMessage: r.errorMessage ?? null,
    resource: resourceOf(e, r),
    byEmulator: type === "IAMUser" && user === EMULATOR_USER,
    internal: isInternal(r),
  };
}

/** The most selective filter goes to CloudTrail (it takes one); the rest are applied here. */
function lookupOf(q: TEventsQuery): LookupAttribute | null {
  if (q.name) return { AttributeKey: "EventName", AttributeValue: q.name };
  if (q.user) return { AttributeKey: "Username", AttributeValue: q.user };
  if (q.source) return { AttributeKey: "EventSource", AttributeValue: eventSourceOf(q.source) };
  if (q.readOnly !== "all") return { AttributeKey: "ReadOnly", AttributeValue: q.readOnly };
  return null;
}

function keep(s: TEventSummary, q: TEventsQuery): boolean {
  if (q.name && s.name !== q.name) return false;
  if (q.user && s.user !== q.user && s.user.split("/").pop() !== q.user) return false;
  if (q.source && s.source !== eventSourceOf(q.source)) return false;
  if (q.readOnly !== "all" && String(s.readOnly) !== q.readOnly) return false;
  if (q.errors === "true" && !s.error) return false;
  return true;
}

/** A page of the history, newest first: at least 50 matches, or as many as 500 events give. */
export async function listEvents(q: TEventsQuery): Promise<TEventPage> {
  const { cloudtrail } = await getClients();
  if (q.start && q.end && Date.parse(q.start) > Date.parse(q.end)) throw new ApiError(400, "VALIDATION_FAILED", "The start is after the end", { fields: { start: ["The start is after the end"] } });
  const attribute = lookupOf(q);
  const events: TEventSummary[] = [];
  let next: string | undefined = q.next || undefined;
  let scanned = 0;
  do {
    const page = await trail(() =>
      cloudtrail.send(
        new LookupEventsCommand({
          LookupAttributes: attribute ? [attribute] : undefined,
          StartTime: q.start ? new Date(q.start) : undefined,
          EndTime: q.end ? new Date(q.end) : undefined,
          MaxResults: 50,
          NextToken: next,
        }),
      ),
    );
    const got = page.Events ?? [];
    scanned += got.length;
    for (const e of got) {
      const s = summaryOf(e);
      if (keep(s, q)) events.push(s);
    }
    next = page.NextToken || undefined;
  } while (next && events.length < 50 && scanned < SCAN_LIMIT);
  return { events, next: next ?? null, scanned };
}

const pretty = (v: unknown) => (v && typeof v === "object" && Object.keys(v).length ? JSON.stringify(v, null, 2) : null);

function checksOf(s: TEventSummary, r: TRecord): TCheck[] {
  const checks: TCheck[] = [];
  if (s.internal) checks.push(check("Who", "info", "The emulator itself made this call (its user agent is the emulator's own SDK, on Linux). AWS Config's recorder makes calls like it, for every bucket and queue about twice a second, while it records."));
  else if (s.byEmulator)
    checks.push(check("Who", "info", "Credited to the emulator's own user. In AWS Emulator, calls by any other IAM user are credited to it too, so another user may have made it. Calls under an assumed role are credited to the role."));
  else if (s.userType === "AssumedRole") checks.push(check("Who", "pass", `The role ${s.user.split("/")[0]}, in the session ${s.user.split("/").slice(1).join("/") || "(none)"}.`));
  else checks.push(check("Who", "pass", `${s.userType === "IAMUser" ? "The IAM user" : s.userType || "The caller"} ${s.user}.`));
  if (s.error && /AccessDenied|UnauthorizedOperation|NotAuthorized/i.test(s.error))
    checks.push(check("Result", "fail", `Refused (${s.error})${s.errorMessage ? `: ${s.errorMessage}` : ""}. The caller's policies don't allow it: open the user or role to see what they may do.`));
  else if (s.error) checks.push(check("Result", "fail", `Failed with ${s.error}${s.errorMessage ? `: ${s.errorMessage}` : ""}.`));
  else checks.push(check("Result", "pass", "Succeeded."));
  checks.push(
    check(
      "Kind",
      "info",
      `${s.readOnly ? "A read" : "A write"}, ${s.category === "Data" ? "a data event: only trails that select data events record it" : "a management event: trails record it, and event history keeps it (for 90 days on AWS; here, among the newest 20,000 or so calls)"}.`,
    ),
  );
  if (!r.sourceIPAddress) checks.push(check("Where from", "info", "The emulator doesn't record the caller's IP address."));
  return checks;
}

function verdictOf(s: TEventSummary): string {
  const who = s.internal ? "The emulator" : s.userType === "AssumedRole" ? `The role session ${s.user}` : s.user;
  const what = `${s.name}${s.resource ? ` on ${s.resource.type} ${s.resource.name}` : ""}`;
  const when = s.time ? ` at ${utc(s.time)}` : "";
  if (s.error && /AccessDenied|UnauthorizedOperation|NotAuthorized/i.test(s.error)) return `${who} called ${what}${when}: it was refused (${s.error}).`;
  if (s.error) return `${who} called ${what}${when}: it failed with ${s.error}.`;
  return `${who} called ${what}${when}: it succeeded.`;
}

export async function getEvent(id: string): Promise<TEvent> {
  const { cloudtrail } = await getClients();
  const page = await trail(() => cloudtrail.send(new LookupEventsCommand({ LookupAttributes: [{ AttributeKey: "EventId", AttributeValue: id }], MaxResults: 1 })));
  const e = page.Events?.find((x) => x.EventId === id);
  if (!e) throw new ApiError(404, "EVENT_NOT_FOUND", "No event has this ID");
  const r = recordOf(e);
  const s = summaryOf(e);
  const roleName = s.userType === "AssumedRole" ? s.user.split("/")[0] : null;
  const userHref = roleName ? `/iam/roles/${encodeURIComponent(roleName)}` : s.userType === "IAMUser" && !s.byEmulator ? `/iam/users/${encodeURIComponent(s.user)}` : null;
  return {
    ...s,
    region: r.awsRegion ?? "",
    accessKeyId: r.userIdentity?.accessKeyId ?? e.AccessKeyId ?? null,
    principal: r.userIdentity?.arn ?? null,
    userAgent: r.userAgent ?? null,
    sourceIp: r.sourceIPAddress ?? null,
    userHref,
    requestParameters: pretty(r.requestParameters),
    responseElements: pretty(r.responseElements),
    raw: JSON.stringify(r, null, 2),
    verdict: verdictOf(s),
    checks: checksOf(s, r),
  };
}
