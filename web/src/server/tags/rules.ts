/** Pure rules of "Resources by tag": what an ARN names, which tags count, and the order. */

import type { TAllowStatement, TTagSummary } from "@/features/tags/types";

export type TTags = Record<string, string>;

export type TArnParts = { service: string; type: string; id: string };

/**
 * The service, resource type and ID an ARN names.
 * `arn:aws:sqs:…:name` and `arn:aws:s3:::name` have no type; others are `type/id` or `type:id`.
 */
export function parseArn(arn: string): TArnParts {
  const parts = arn.split(":");
  const service = parts[2] ?? "";
  const resource = parts.slice(5).join(":");
  if (service === "s3") return { service, type: "bucket", id: resource };
  if (service === "sqs") return { service, type: "queue", id: resource };
  // A topic's ARN ends with its name; a subscription's adds its ID.
  if (service === "sns") return { service, type: "topic", id: resource.split(":")[0] ?? resource };
  // autoScalingGroup:<uuid>:autoScalingGroupName/<name>: known by its name. Lowercase, as the estimate API takes types.
  if (service === "autoscaling" && resource.startsWith("autoScalingGroup:")) return { service, type: "auto-scaling-group", id: resource.split("autoScalingGroupName/")[1] ?? resource };
  // An HTTP API: arn:aws:apigateway:<region>::/apis/<id>.
  if (service === "apigateway" && resource.startsWith("/apis/")) return { service, type: "api", id: resource.slice("/apis/".length).split("/")[0] ?? "" };
  // A REST API: arn:aws:apigateway:<region>::/restapis/<id>.
  if (service === "apigateway" && resource.startsWith("/restapis/")) return { service, type: "restapi", id: resource.slice("/restapis/".length).split("/")[0] ?? "" };
  const cut = resource.search(/[/:]/u);
  if (cut < 0) return { service, type: resource, id: resource };
  const type = resource.slice(0, cut);
  let id = resource.slice(cut + 1);
  // A role or user may have a path: its name is the last part.
  if (service === "iam") id = id.split("/").pop() ?? id;
  // A parameter in a hierarchy is named /a/b, and its ARN says parameter/a/b.
  if (service === "ssm" && type === "parameter" && id.includes("/")) id = `/${id}`;
  // A function's ARN may end with a version or alias.
  if (service === "lambda" && type === "function") id = id.split(":")[0];
  return { service, type, id };
}

/**
 * The `Name` tag, else the service's own name (a security group's), else one from the ID: a load
 * balancer's or target group's own, its load balancer's for a listener or rule, a rule's last part.
 */
export function nameOf(parts: TArnParts, tags: TTags, ownName?: string): string {
  if (tags.Name) return tags.Name;
  if (ownName) return ownName;
  const { service, type, id } = parts;
  if (service === "elasticloadbalancing") {
    const pieces = id.split("/");
    if (type === "loadbalancer") return pieces[1] ?? id;
    if (type === "targetgroup") return pieces[0] ?? id;
    if (type === "listener") return `${pieces[1] ?? id} listener`;
    if (type === "listener-rule") return `${pieces[1] ?? id} rule`;
  }
  if (service === "events" && type === "rule") return id.split("/").pop() ?? id;
  return id;
}

/** Tags AWS sets itself (`aws:…`) can't be chosen or changed: the picker leaves them out. */
export const isUserTag = (key: string) => !key.startsWith("aws:");

export const hasTag = (tags: TTags, key: string, value: string | undefined) => key in tags && (value === undefined || tags[key] === value);

type TSortable = { service: string; type: string; name: string; arn: string };

/** Plain code order, as Rust compares strings, so both APIs list in the same order. */
export const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const byServiceTypeName = (a: TSortable, b: TSortable) =>
  order(a.service, b.service) || order(a.type, b.type) || order(a.name, b.name) || order(a.arn, b.arn);

/** Every user tag in use, with how many resources have each value. Sorted by key, then value. */
export function summarize(all: { tags: TTags }[]): TTagSummary[] {
  const counts = new Map<string, Map<string, number>>();
  for (const { tags } of all) {
    for (const [key, value] of Object.entries(tags)) {
      if (!isUserTag(key)) continue;
      const values = counts.get(key) ?? new Map<string, number>();
      values.set(value, (values.get(value) ?? 0) + 1);
      counts.set(key, values);
    }
  }
  return [...counts.entries()]
    .sort(([a], [b]) => order(a, b))
    .map(([key, values]) => ({
      key,
      values: [...values.entries()].sort(([a], [b]) => order(a, b)).map(([value, count]) => ({ value, count })),
    }));
}

/**
 * The Allow statements of an IAM policy document (URL-encoded, as IAM returns it, or not), in order.
 * Action and Resource may be a string or a list; statements with neither, or that deny, are left out.
 */
export function allowStatements(raw: string): TAllowStatement[] {
  let text = raw;
  try {
    text = decodeURIComponent(raw);
  } catch {
    // Not encoded.
  }
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return [];
  }
  const statement = (doc as { Statement?: unknown } | null)?.Statement;
  const list = Array.isArray(statement) ? statement : statement ? [statement] : [];
  const strings = (v: unknown) => (typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return list.flatMap((s: { Effect?: unknown; Action?: unknown; Resource?: unknown }) => {
    const actions = strings(s?.Action);
    const resources = strings(s?.Resource);
    return s?.Effect === "Allow" && actions.length && resources.length ? [{ actions, resources }] : [];
  });
}
