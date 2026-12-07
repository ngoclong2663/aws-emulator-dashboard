import "server-only";

import {
  type CacheBehavior,
  CreateInvalidationCommand,
  type DefaultCacheBehavior,
  DescribeFunctionCommand,
  type Distribution,
  type DistributionConfig,
  GetDistributionCommand,
  GetDistributionConfigCommand,
  ListInvalidationsCommand,
  ListKeyGroupsCommand,
  ListOriginAccessControlsCommand,
  ListTagsForResourceCommand,
  type Origin,
  paginateListDistributions,
  TestFunctionCommand,
  UpdateDistributionCommand,
} from "@aws-sdk/client-cloudfront";
import { GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { GetBucketPolicyCommand } from "@aws-sdk/client-s3";

import type { TDistributionUpdate, TFunctionTestBody, TInvalidationBody } from "@/features/cloudfront/schemas/cloudfront-schemas";
import type { TBehavior, TDistribution, TDistributionDetails, TDistributionMetrics, TFunctionTest, TGeo, TInvalidation, TOrigin, TTag } from "@/features/cloudfront/types";
import type { TAccess } from "@/features/events/types";
import { getClients } from "@/server/emulator/clients";
import { accessOf } from "@/server/events/access";
import { order } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";
import { bucketOfDomain } from "@/server/tags/diagram";
import { collect } from "@/server/vpc/shared";

const HOUR_MS = 3_600_000;
const CLOUDFRONT = "cloudfront.amazonaws.com";
const GET_OBJECT = ["s3:getobject", "s3:*", "*"] as const;

/** AWS's managed cache policies, by ID. */
const MANAGED_POLICIES: Record<string, string> = {
  "658327ea-f89d-4fab-a63d-7e88639e58f6": "CachingOptimized",
  "4135ea2d-6df8-44a3-9df3-4b5a84be39ad": "CachingDisabled",
  "b2884449-e4de-46a7-ac36-70bc7f1ddd6d": "CachingOptimizedForUncompressedObjects",
  "83da9c7e-98b4-4e11-a168-04f0df8e2c65": "UseOriginCacheControlHeaders",
  "4cc15a8a-d715-48a4-82b8-cc0b614638fe": "UseOriginCacheControlHeaders-QueryStrings",
};

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();
const iso = (d: Date | undefined) => (d ? d.toISOString() : null);

export async function cloudfront<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    if (code === "NoSuchDistribution") throw new ApiError(404, "DISTRIBUTION_NOT_FOUND", "The distribution does not exist");
    if (code === "NoSuchFunctionExists" || code === "EntityNotFound") throw new ApiError(404, "FUNCTION_NOT_FOUND", "The function does not exist");
    if (code === "PreconditionFailed" || code === "InvalidIfMatchVersion" || code === "IllegalUpdate") throw new ApiError(409, "DISTRIBUTION_BUSY", messageOf(err) || "The distribution changed meanwhile: try again");
    if (code === "InvalidArgument" || code.startsWith("TooMany") || code === "TestFunctionFailed") throw new ApiError(400, "AWS_VALIDATION_ERROR", messageOf(err) || "CloudFront refused the request");
    throw err;
  }
}

function distributionOf(d: { Id?: string; ARN?: string; DomainName?: string; Status?: string } & { config: DistributionConfig | undefined }, tags: TTag[]): TDistribution {
  const c = d.config;
  return {
    id: d.Id ?? "",
    arn: d.ARN ?? "",
    domain: d.DomainName ?? "",
    status: d.Status ?? "",
    enabled: c?.Enabled ?? false,
    comment: c?.Comment ?? "",
    name: tags.find((t) => t.key === "Name")?.value ?? "",
    aliases: c?.Aliases?.Items ?? [],
    origins: c?.Origins?.Quantity ?? 0,
    priceClass: c?.PriceClass ?? "",
  };
}

async function tagsOf(arn: string): Promise<TTag[]> {
  const { cloudfront: client } = await getClients();
  const out = await client.send(new ListTagsForResourceCommand({ Resource: arn })).catch(() => null);
  return (out?.Tags?.Items ?? []).map((t) => ({ key: t.Key ?? "", value: t.Value ?? "" })).sort((a, b) => order(a.key, b.key));
}

export function listDistributions(): Promise<{ distributions: TDistribution[] }> {
  return cloudfront(async () => {
    const { cloudfront: client } = await getClients();
    const items = await collect(paginateListDistributions({ client }, {}), (p) => p.DistributionList?.Items);
    const distributions = await Promise.all(
      items.map(async (d) =>
        distributionOf(
          { ...d, config: { Enabled: d.Enabled, Comment: d.Comment, Aliases: d.Aliases, Origins: d.Origins, PriceClass: d.PriceClass } as DistributionConfig },
          await tagsOf(d.ARN ?? ""),
        ),
      ),
    );
    return { distributions: distributions.sort((a, b) => order(a.name || a.id, b.name || b.id)) };
  });
}

/** The statement that lets one distribution read a bucket through its origin access control. */
export const bucketStatement = (bucket: string, distributionArn: string) =>
  JSON.stringify(
    { Effect: "Allow", Principal: { Service: CLOUDFRONT }, Action: "s3:GetObject", Resource: `arn:aws:s3:::${bucket}/*`, Condition: { StringEquals: { "AWS:SourceArn": distributionArn } } },
    null,
    2,
  );

/** Whether the bucket lets this distribution read: signed with OAC as the CloudFront service, else as anyone. */
async function bucketAccess(bucket: string, path: string, signed: boolean, distributionArn: string): Promise<TAccess> {
  const { s3 } = await getClients();
  let policy: string | undefined;
  try {
    policy = (await s3.send(new GetBucketPolicyCommand({ Bucket: bucket }))).Policy;
  } catch (err) {
    const code = codeOf(err);
    if (code === "NoSuchBucket") return "missing";
    if (code !== "NoSuchBucketPolicy") return "unknown";
  }
  const accountId = distributionArn.split(":")[4] ?? "";
  return accessOf(policy, { resourceArn: `arn:aws:s3:::${bucket}${path}/*`, ruleArn: signed ? distributionArn : "", accountId, actions: GET_OBJECT, service: signed ? CLOUDFRONT : "anonymous" });
}

async function originOf(o: Origin, oacNames: ReadonlyMap<string, string>, distributionArn: string): Promise<TOrigin> {
  const s3 = Boolean(o.S3OriginConfig);
  const bucket = s3 ? bucketOfDomain(o.DomainName ?? "") : null;
  const oacId = o.OriginAccessControlId || null;
  const oai = o.S3OriginConfig?.OriginAccessIdentity || null;
  const access: TAccess = bucket && !oai ? await bucketAccess(bucket, o.OriginPath ?? "", Boolean(oacId), distributionArn) : bucket && oai ? "unknown" : null;
  return {
    id: o.Id ?? "",
    domain: o.DomainName ?? "",
    kind: s3 ? "s3" : "custom",
    bucket,
    path: o.OriginPath ?? "",
    oac: oacId ? { id: oacId, name: oacNames.get(oacId) ?? "" } : null,
    oai,
    access,
    statement: bucket && oacId && access === "refused" ? bucketStatement(bucket, distributionArn) : null,
  };
}

function behaviorOf(b: CacheBehavior | DefaultCacheBehavior, keyGroupNames: ReadonlyMap<string, string>): TBehavior {
  const policy = b.CachePolicyId ? (MANAGED_POLICIES[b.CachePolicyId] ?? b.CachePolicyId) : "Legacy cache settings";
  return {
    path: "PathPattern" in b ? (b.PathPattern ?? null) : null,
    origin: b.TargetOriginId ?? "",
    viewerProtocol: b.ViewerProtocolPolicy ?? "",
    cachePolicy: policy,
    methods: b.AllowedMethods?.Items ?? [],
    functions: (b.FunctionAssociations?.Items ?? []).map((f) => ({ event: f.EventType ?? "", arn: f.FunctionARN ?? "", name: (f.FunctionARN ?? "").split("/").at(-1) ?? "" })),
    lambdas: (b.LambdaFunctionAssociations?.Items ?? []).map((f) => ({ event: f.EventType ?? "", arn: f.LambdaFunctionARN ?? "" })),
    keyGroups: b.TrustedKeyGroups?.Enabled ? (b.TrustedKeyGroups.Items ?? []).map((id) => keyGroupNames.get(id) ?? id) : [],
  };
}

const geoOf = (c: DistributionConfig | undefined): TGeo => {
  const g = c?.Restrictions?.GeoRestriction;
  const type = g?.RestrictionType === "whitelist" || g?.RestrictionType === "blacklist" ? g.RestrictionType : "none";
  return { type, countries: [...(g?.Items ?? [])].sort(order) };
};

/** The last hour: requests (sum) and error rates (average); null when the emulator recorded none. */
async function metricsOf(id: string): Promise<TDistributionMetrics> {
  const { cloudwatch } = await getClients();
  const now = Date.now();
  const metric = (Id: string, MetricName: string, Stat: string) => ({
    Id,
    MetricStat: { Metric: { Namespace: "AWS/CloudFront", MetricName, Dimensions: [{ Name: "DistributionId", Value: id }, { Name: "Region", Value: "Global" }] }, Period: 60, Stat },
  });
  try {
    const out = await cloudwatch.send(
      new GetMetricDataCommand({
        StartTime: new Date(now - HOUR_MS),
        EndTime: new Date(now + 60_000),
        MetricDataQueries: [metric("requests", "Requests", "Sum"), metric("e4", "4xxErrorRate", "Average"), metric("e5", "5xxErrorRate", "Average")],
      }),
    );
    const values = (key: string) => out.MetricDataResults?.find((r) => r.Id === key)?.Values ?? [];
    const sum = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) : null);
    const mean = (v: number[]) => (v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null);
    return { requests: sum(values("requests")), errorRate4xx: mean(values("e4")), errorRate5xx: mean(values("e5")) };
  } catch {
    return { requests: null, errorRate4xx: null, errorRate5xx: null };
  }
}

async function namesOfAccessControls(): Promise<Map<string, string>> {
  const { cloudfront: client } = await getClients();
  const out = await client.send(new ListOriginAccessControlsCommand({})).catch(() => null);
  return new Map((out?.OriginAccessControlList?.Items ?? []).map((o) => [o.Id ?? "", o.Name ?? ""]));
}

async function namesOfKeyGroups(): Promise<Map<string, string>> {
  const { cloudfront: client } = await getClients();
  const out = await client.send(new ListKeyGroupsCommand({})).catch(() => null);
  return new Map((out?.KeyGroupList?.Items ?? []).map((k) => [k.KeyGroup?.Id ?? "", k.KeyGroup?.KeyGroupConfig?.Name ?? ""]));
}

export async function distributionOfId(id: string): Promise<Distribution> {
  const { cloudfront: client } = await getClients();
  const { Distribution: d } = await client.send(new GetDistributionCommand({ Id: id }));
  if (!d) throw new ApiError(404, "DISTRIBUTION_NOT_FOUND", "The distribution does not exist");
  return d;
}

/** Origins with their bucket checks, behaviours in the order CloudFront tries them (the default last). */
export async function partsOf(d: Distribution): Promise<{ originList: TOrigin[]; behaviors: TBehavior[] }> {
  const c = d.DistributionConfig;
  const [oacNames, keyGroupNames] = await Promise.all([namesOfAccessControls(), namesOfKeyGroups()]);
  const originList = await Promise.all((c?.Origins?.Items ?? []).map((o) => originOf(o, oacNames, d.ARN ?? "")));
  const behaviors = [...(c?.CacheBehaviors?.Items ?? []).map((b) => behaviorOf(b, keyGroupNames)), ...(c?.DefaultCacheBehavior ? [behaviorOf(c.DefaultCacheBehavior, keyGroupNames)] : [])];
  return { originList, behaviors };
}

export function getDistribution(id: string): Promise<TDistributionDetails> {
  return cloudfront(async () => {
    const { cloudfront: client } = await getClients();
    const d = await distributionOfId(id);
    const c = d.DistributionConfig;
    const [parts, invalidations, tags, metrics] = await Promise.all([
      partsOf(d),
      client.send(new ListInvalidationsCommand({ DistributionId: id, MaxItems: 20 })).catch(() => null),
      tagsOf(d.ARN ?? ""),
      metricsOf(id),
    ]);
    const list: TInvalidation[] = (invalidations?.InvalidationList?.Items ?? []).map((i) => ({ id: i.Id ?? "", status: i.Status ?? "", createdAt: iso(i.CreateTime) }));
    return {
      ...distributionOf({ ...d, config: c }, tags),
      defaultRoot: c?.DefaultRootObject ?? "",
      ...parts,
      groups: (c?.OriginGroups?.Items ?? []).map((g) => ({ id: g.Id ?? "", members: (g.Members?.Items ?? []).map((m) => m.OriginId ?? ""), statusCodes: g.FailoverCriteria?.StatusCodes?.Items ?? [] })),
      errors: (c?.CustomErrorResponses?.Items ?? []).map((e) => ({ code: e.ErrorCode ?? 0, page: e.ResponsePagePath || null, responseCode: e.ResponseCode || null, ttl: e.ErrorCachingMinTTL ?? null })),
      geo: geoOf(c),
      invalidations: list.sort((a, b) => order(b.createdAt ?? "", a.createdAt ?? "")),
      metrics,
      tags,
    };
  });
}

export function createInvalidation(body: TInvalidationBody): Promise<TInvalidation> {
  return cloudfront(async () => {
    const { cloudfront: client } = await getClients();
    const out = await client.send(new CreateInvalidationCommand({ DistributionId: body.id, InvalidationBatch: { CallerReference: crypto.randomUUID(), Paths: { Quantity: body.paths.length, Items: body.paths } } }));
    return { id: out.Invalidation?.Id ?? "", status: out.Invalidation?.Status ?? "", createdAt: iso(out.Invalidation?.CreateTime) };
  });
}

/** Runs the function's development stage on a made-up viewer event, as CloudFront's console does. */
export function testFunction(body: TFunctionTestBody): Promise<TFunctionTest> {
  return cloudfront(async () => {
    const { cloudfront: client } = await getClients();
    const { ETag } = await client.send(new DescribeFunctionCommand({ Name: body.name, Stage: "DEVELOPMENT" }));
    const [uri, query = ""] = body.uri.split("?");
    const querystring = Object.fromEntries([...new URLSearchParams(query)].map(([k, v]) => [k, { value: v }]));
    const event = {
      version: "1.0",
      context: { eventType: body.event },
      viewer: { ip: "198.51.100.10" },
      request: { method: body.method, uri, querystring, headers: { host: { value: "example.cloudfront.net" } }, cookies: {} },
      ...(body.event === "viewer-response" ? { response: { statusCode: 200, statusDescription: "OK", headers: {}, cookies: {} } } : {}),
    };
    const out = await client.send(new TestFunctionCommand({ Name: body.name, IfMatch: ETag, Stage: "DEVELOPMENT", EventObject: new TextEncoder().encode(JSON.stringify(event)) }));
    const r = out.TestResult;
    let output: unknown = r?.FunctionOutput ?? null;
    try {
      output = r?.FunctionOutput ? JSON.parse(r.FunctionOutput) : null;
    } catch {
      // Not JSON: kept as text.
    }
    const utilization = r?.ComputeUtilization ? Number.parseFloat(r.ComputeUtilization) : null;
    return { output, error: r?.FunctionErrorMessage || null, utilization: Number.isFinite(utilization) ? utilization : null, logs: r?.FunctionExecutionLogs ?? [] };
  });
}

/** Enabled and geo restriction, with the ETag CloudFront wants, so a change made meanwhile isn't overwritten. */
export function updateDistribution(body: TDistributionUpdate): Promise<{ id: string; status: string }> {
  return cloudfront(async () => {
    const { cloudfront: client } = await getClients();
    const { DistributionConfig: config, ETag } = await client.send(new GetDistributionConfigCommand({ Id: body.id }));
    if (!config) throw new ApiError(404, "DISTRIBUTION_NOT_FOUND", "The distribution does not exist");
    if (body.enabled !== undefined) config.Enabled = body.enabled;
    if (body.geo) config.Restrictions = { GeoRestriction: { RestrictionType: body.geo.type, Quantity: body.geo.countries.length, ...(body.geo.countries.length ? { Items: body.geo.countries } : {}) } };
    const out = await client.send(new UpdateDistributionCommand({ Id: body.id, IfMatch: ETag, DistributionConfig: config }));
    return { id: body.id, status: out.Distribution?.Status ?? "" };
  });
}
