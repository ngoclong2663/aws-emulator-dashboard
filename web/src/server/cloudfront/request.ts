import "server-only";

import { request as httpsRequest } from "node:https";

import type { TRequestBody } from "@/features/cloudfront/schemas/cloudfront-schemas";
import type { TBehavior, TOrigin, TOriginGroup, TRequestResult } from "@/features/cloudfront/types";
import { getEmulatorConfig } from "@/server/emulator/config";
import { ApiError } from "@/server/http/api-error";

import { cloudfront, distributionOfId, partsOf } from "./distributions";

const TIMEOUT_MS = 5_000;
const BODY_SHOWN = 2_048;
/** Stop reading after this much: the console shows the start and the size. */
const BODY_READ_MAX = 1024 * 1024;
const KEPT_HEADERS = ["x-cache", "location", "content-type", "content-length", "age", "server"];

/** CloudFront path patterns: * is any run of characters (slashes too), ? one character, case-sensitive. */
export function patternMatches(pattern: string, path: string): boolean {
  const p = pattern.startsWith("/") ? pattern : `/${pattern}`;
  const source = p.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${source}$`).test(path);
}

/** The first behaviour whose pattern matches, else the default (the last one). */
export const behaviorFor = (behaviors: TBehavior[], path: string): TBehavior | undefined => behaviors.find((b) => b.path === null || patternMatches(b.path, path));

type TReply = { status: number; statusText: string; headers: Record<string, string>; body: string; bytes: number };

export type TExplainInput = {
  path: string;
  query: URLSearchParams;
  reply: TReply;
  enabled: boolean;
  geo: { type: string; countries: string[] };
  behavior: TBehavior | undefined;
  origin: TOrigin | undefined;
  group: TOriginGroup | undefined;
  errorPages: { code: number; page: string | null }[];
  now: number;
};

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** Why the reply is what it is, from its status, headers and body and the distribution's configuration. */
export function explain(x: TExplainInput): string[] {
  const { reply, behavior, origin, group } = x;
  const cache = (reply.headers["x-cache"] ?? "").split(" ")[0];
  const body = reply.body;
  const out: string[] = [];
  const where = behavior ? (behavior.path ? `The path matched the behaviour ${behavior.path}` : "No path pattern matched, so the default behaviour (*) applied") : "";
  if (where) out.push(`${where}: its target is ${group ? `the origin group ${group.id}` : `the origin ${behavior?.origin}`}.`);

  if (cache === "FunctionGeneratedResponse") {
    const fn = behavior?.functions.find((f) => f.event === "viewer-request");
    out.push(`The CloudFront Function ${fn?.name ?? ""} made this response itself at viewer request, so neither the cache nor the origin was asked.`.replace("  ", " "));
    return out;
  }
  if (body.includes("configured to block access from your country")) {
    const countries = list(x.geo.countries);
    out.push(
      x.geo.type === "whitelist"
        ? `Geographic restriction: only viewers in ${countries} are allowed, and the emulator treats every viewer as being in the US.`
        : `Geographic restriction: viewers in ${countries} are blocked, and the emulator treats every viewer as being in the US.`,
    );
    return out;
  }
  if (!x.enabled && reply.status === 403) {
    out.push("The distribution is disabled: CloudFront refuses every request until it is enabled again.");
    return out;
  }
  if (body.includes("<Code>MissingKey</Code>")) {
    out.push(`This behaviour only serves signed URLs or signed cookies (key group ${list(behavior?.keyGroups ?? [])}), and the request had neither.`);
    return out;
  }
  const signed = x.query.has("Signature") || x.query.has("Key-Pair-Id");
  if (reply.status === 403 && signed && body.includes("<Code>AccessDenied</Code>") && !reply.headers["x-amz-request-id"]) {
    const expires = Number(x.query.get("Expires") ?? Number.NaN);
    if (Number.isFinite(expires) && expires * 1000 < x.now) out.push(`The signed URL expired at ${new Date(expires * 1000).toISOString()}, so CloudFront refuses it.`);
    else out.push(`The signature doesn't match: the URL was changed after signing, or signed with a key that isn't in key group ${list(behavior?.keyGroups ?? [])}.`);
    return out;
  }
  if (reply.status === 502) {
    out.push(
      group
        ? `The target is an origin group. AWS would try ${list(group.members)} in turn when the first answers ${group.statusCodes.join(" or ")}; the emulator answers 502 for every origin group.`
        : "CloudFront couldn't connect to the origin.",
    );
    return out;
  }
  if (reply.status === 403 && body.includes("<Code>AccessDenied</Code>") && origin?.kind === "s3") {
    if (origin.access === "refused" && origin.oac) out.push(`The bucket ${origin.bucket} refused: its policy doesn't let this distribution read through the origin access control ${origin.oac.name || origin.oac.id}. The origin shows the statement to add.`);
    else if (origin.access === "refused") out.push(`The origin has no origin access control, so CloudFront asks the bucket ${origin.bucket} as an anonymous viewer, and the bucket refuses.`);
    else if (origin.access === "missing") out.push(`The bucket ${origin.bucket} doesn't exist.`);
    else out.push(`The bucket lets this distribution read, so the object ${`${origin.path}${x.path}`.replace(/^\//, "")} doesn't exist: S3 answers 403, not 404, to a reader that may not list the bucket.`);
    const page = x.errorPages.find((e) => e.code === 403);
    if (page?.page) out.push(`AWS would answer with the custom error page ${page.page}; the emulator doesn't use custom error responses.`);
    return out;
  }
  if (reply.status >= 400) {
    const page = x.errorPages.find((e) => e.code === reply.status);
    out.push(`The origin answered ${reply.status}.`);
    if (page?.page) out.push(`AWS would answer with the custom error page ${page.page}; the emulator doesn't use custom error responses.`);
    return out;
  }
  if (cache === "Hit") out.push("Hit: CloudFront answered from its cache without asking the origin. A changed object stays cached until it expires or is invalidated.");
  else if (cache === "Miss") out.push(`Miss: CloudFront fetched it from ${origin?.bucket ? `the bucket ${origin.bucket} (key ${`${origin.path}${x.path}`.replace(/^\//, "")})` : `the origin ${origin?.domain ?? ""}`} and keeps it for the next viewer (cache policy ${behavior?.cachePolicy ?? ""}).`);
  return out;
}

function fetchFromDistribution(domain: string, path: string): Promise<TReply> {
  const [host, portText] = domain.split(":");
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      // The emulator's distributions use a self-signed certificate ("rcgen self signed cert"); only 127.0.0.1 skips the check.
      { host, port: portText ? Number(portText) : 443, path, method: "GET", rejectUnauthorized: host !== "127.0.0.1", timeout: TIMEOUT_MS, headers: { "user-agent": "emulator-console" } },
      (res) => {
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes <= BODY_READ_MAX) chunks.push(chunk);
          else res.destroy();
        });
        const finish = () => {
          const headers: Record<string, string> = {};
          for (const name of [...KEPT_HEADERS, "x-amz-request-id"]) {
            const value = res.headers[name];
            if (value !== undefined) headers[name] = Array.isArray(value) ? value.join(", ") : value;
          }
          resolve({ status: res.statusCode ?? 0, statusText: res.statusMessage ?? "", headers, body: Buffer.concat(chunks).toString("utf8"), bytes });
        };
        res.on("end", finish);
        res.on("close", finish);
      },
    );
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    req.on("error", reject);
    req.end();
  });
}

/** Sends a GET through the distribution, as a viewer would, and explains the reply. */
export function requestThrough(body: TRequestBody): Promise<TRequestResult> {
  return cloudfront(async () => {
    const d = await distributionOfId(body.id);
    const c = d.DistributionConfig;
    const domain = d.DomainName ?? "";
    const [path, query = ""] = body.path.split("?");
    let reply: TReply;
    try {
      reply = await fetchFromDistribution(domain, body.path);
    } catch (err) {
      const code = (err as { code?: string }).code ?? "";
      if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "EHOSTUNREACH" || code === "ECONNRESET") {
        const quoted = `'https://${domain}${body.path}'`;
        throw new ApiError(503, "DISTRIBUTION_UNREACHABLE", "The distribution answers only inside the emulator's container. Run the command, or start the console with make console.", {
          command: `docker exec aws-emulator-${getEmulatorConfig().port} curl -sk -D - ${quoted}`,
        });
      }
      throw err;
    }
    const { originList, behaviors } = await partsOf(d);
    const behavior = behaviorFor(behaviors, path);
    const groups = (c?.OriginGroups?.Items ?? []).map((g) => ({ id: g.Id ?? "", members: (g.Members?.Items ?? []).map((m) => m.OriginId ?? ""), statusCodes: g.FailoverCriteria?.StatusCodes?.Items ?? [] }));
    const group = groups.find((g) => g.id === behavior?.origin);
    const origin = originList.find((o) => o.id === (group ? group.members[0] : behavior?.origin));
    const explained = explain({
      path,
      query: new URLSearchParams(query),
      reply,
      enabled: c?.Enabled ?? false,
      geo: { type: c?.Restrictions?.GeoRestriction?.RestrictionType ?? "none", countries: c?.Restrictions?.GeoRestriction?.Items ?? [] },
      behavior,
      origin,
      group,
      errorPages: (c?.CustomErrorResponses?.Items ?? []).map((e) => ({ code: e.ErrorCode ?? 0, page: e.ResponsePagePath || null })),
      now: Date.now(),
    });
    const headers = Object.fromEntries(Object.entries(reply.headers).filter(([name]) => name !== "x-amz-request-id"));
    return {
      url: `https://${domain}${body.path}`,
      status: reply.status,
      statusText: reply.statusText,
      headers,
      body: reply.body.slice(0, BODY_SHOWN),
      bytes: reply.bytes,
      behavior: behavior?.path ?? null,
      origin: group?.id ?? behavior?.origin ?? "",
      explain: explained,
    };
  });
}
