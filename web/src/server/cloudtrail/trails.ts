import "server-only";

import { gunzipSync } from "node:zlib";

import { DescribeTrailsCommand, GetEventSelectorsCommand, GetTrailStatusCommand, ListTagsCommand, type Trail } from "@aws-sdk/client-cloudtrail";
import { GetBucketPolicyCommand, GetObjectCommand, HeadBucketCommand, ListObjectsV2Command, type _Object } from "@aws-sdk/client-s3";

import type { TCheck, TFileRecord, TReadWrite, TSelector, TTrail, TTrailFile, TTrailSummary } from "@/features/cloudtrail/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { userOf } from "./events";
import { checkPolicy, deliveryPath, neededPolicyText, needsOf } from "./policy";
import { accountId, check, codeOf, iso, serviceOf, trail, utc } from "./shared";

/** The emulator's limit on objects in one bucket (s3.md). */
export const BUCKET_OBJECT_LIMIT = 1000;
const FILES_SHOWN = 5;

async function statusOf(name: string) {
  const { cloudtrail } = await getClients();
  return trail(() => cloudtrail.send(new GetTrailStatusCommand({ Name: name })));
}

function summaryOf(t: Trail, s: Awaited<ReturnType<typeof statusOf>> | null): TTrailSummary {
  return {
    name: t.Name ?? "",
    arn: t.TrailARN ?? "",
    bucket: t.S3BucketName ?? "",
    prefix: t.S3KeyPrefix || null,
    homeRegion: t.HomeRegion ?? "",
    multiRegion: Boolean(t.IsMultiRegionTrail),
    logging: Boolean(s?.IsLogging),
    latestDelivery: iso(s?.LatestDeliveryTime),
    latestDeliveryError: s?.LatestDeliveryError || null,
  };
}

export async function listTrails(): Promise<TTrailSummary[]> {
  const { cloudtrail } = await getClients();
  const r = await trail(() => cloudtrail.send(new DescribeTrailsCommand({ includeShadowTrails: false })));
  const trails = r.trailList ?? [];
  const statuses = await Promise.all(trails.map((t) => statusOf(t.TrailARN ?? t.Name ?? "").catch(() => null)));
  return trails.map((t, i) => summaryOf(t, statuses[i])).sort((a, b) => a.name.localeCompare(b.name));
}

async function bucketPolicy(bucket: string): Promise<{ exists: boolean; policy: string | null }> {
  const { s3 } = await getClients();
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch (err) {
    if (codeOf(err) === "NotFound" || codeOf(err) === "NoSuchBucket") return { exists: false, policy: null };
    throw err;
  }
  try {
    return { exists: true, policy: (await s3.send(new GetBucketPolicyCommand({ Bucket: bucket }))).Policy ?? null };
  } catch (err) {
    if (codeOf(err) === "NoSuchBucketPolicy") return { exists: true, policy: null };
    throw err;
  }
}

function recordsOf(body: Buffer): TFileRecord[] {
  try {
    const doc = JSON.parse(gunzipSync(body).toString("utf8")) as { Records?: Record<string, unknown>[] };
    return (doc.Records ?? []).map((r) => ({
      time: typeof r.eventTime === "string" ? r.eventTime : null,
      name: String(r.eventName ?? ""),
      service: serviceOf(String(r.eventSource ?? "")),
      user: userOf(r).user,
      category: String(r.eventCategory ?? "Management"),
      error: typeof r.errorCode === "string" ? r.errorCode : null,
    }));
  } catch {
    return [];
  }
}

/** The bucket's objects under the trail's path, and the newest files with their records. */
async function filesOf(bucket: string, path: string): Promise<{ count: number; files: TTrailFile[] }> {
  const { s3 } = await getClients();
  const objects: _Object[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));
    objects.push(...(page.Contents ?? []));
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  const logs = objects.filter((o) => (o.Key ?? "").startsWith(path) && (o.Key ?? "").endsWith(".json.gz"));
  logs.sort((a, b) => (b.LastModified?.getTime() ?? 0) - (a.LastModified?.getTime() ?? 0) || (b.Key ?? "").localeCompare(a.Key ?? ""));
  const files = await Promise.all(
    logs.slice(0, FILES_SHOWN).map(async (o) => {
      const got = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.Key }));
      const body = Buffer.from((await got.Body?.transformToByteArray()) ?? []);
      return { key: o.Key ?? "", size: o.Size ?? 0, modified: iso(o.LastModified), records: recordsOf(body) };
    }),
  );
  return { count: objects.length, files };
}

function selectorsOf(r: { EventSelectors?: { ReadWriteType?: string; IncludeManagementEvents?: boolean; DataResources?: { Type?: string; Values?: string[] }[] }[] }): TSelector[] {
  return (r.EventSelectors ?? []).map((s) => {
    const data = s.DataResources ?? [];
    const buckets = data.filter((d) => d.Type === "AWS::S3::Object").flatMap((d) => d.Values ?? []);
    return {
      readWrite: (s.ReadWriteType as TReadWrite | undefined) ?? "All",
      management: s.IncludeManagementEvents ?? true,
      dataBuckets: buckets.map((v) => v.replace(/^arn:aws:s3:::/, "").replace(/\/.*$/, "")).filter(Boolean),
      otherData: data.filter((d) => d.Type !== "AWS::S3::Object").map((d) => `${d.Type}: ${(d.Values ?? []).join(", ")}`),
    };
  });
}

const selectorText = (s: TSelector[]) => {
  if (!s.length) return "All management events, reads and writes (the default).";
  return s
    .map((x) => {
      const kinds = x.readWrite === "All" ? "reads and writes" : x.readWrite === "ReadOnly" ? "reads only" : "writes only";
      const parts = [x.management ? `management events (${kinds})` : `no management events`];
      if (x.dataBuckets.length) parts.push(`S3 object data events for ${x.dataBuckets.join(", ")}`);
      parts.push(...x.otherData);
      return parts.join(", ");
    })
    .join("; ")
    .replace(/^./, (c) => c.toUpperCase())
    .concat(".");
};

export async function getTrail(name: string): Promise<TTrail> {
  const { cloudtrail } = await getClients();
  const found = await trail(() => cloudtrail.send(new DescribeTrailsCommand({ trailNameList: [name] })));
  const t = found.trailList?.find((x) => x.Name === name || x.TrailARN === name);
  if (!t) throw new ApiError(404, "TRAIL_NOT_FOUND", "The trail does not exist");
  const arn = t.TrailARN ?? name;
  const [status, selectors, tags, account] = await Promise.all([
    statusOf(arn),
    trail(() => cloudtrail.send(new GetEventSelectorsCommand({ TrailName: arn }))),
    trail(() => cloudtrail.send(new ListTagsCommand({ ResourceIdList: [arn] }))).catch(() => null),
    accountId(),
  ]);
  const bucket = t.S3BucketName ?? "";
  const prefix = t.S3KeyPrefix ?? "";
  const { exists, policy } = await bucketPolicy(bucket);
  const needs = needsOf("cloudtrail", bucket, prefix, account);
  const results = checkPolicy(policy, "cloudtrail", needs);
  const policyOk = exists && results.every((r) => r.allowed && !r.denied);
  const path = deliveryPath("cloudtrail", prefix, account) + "CloudTrail/";
  const { count, files } = exists ? await filesOf(bucket, path) : { count: 0, files: [] };
  const sels = selectorsOf(selectors);
  const summary = summaryOf(t, status);

  const checks: TCheck[] = [];
  checks.push(exists ? check("Bucket", "pass", `The bucket ${bucket} exists.`) : check("Bucket", "fail", `The bucket ${bucket} doesn't exist: CloudTrail has nowhere to deliver. Create it, or point the trail at another bucket.`));
  if (exists) {
    for (const r of results) {
      const what = r.action === "s3:GetBucketAcl" ? "read the bucket's ACL" : `write files under ${r.resource.replace(`arn:aws:s3:::${bucket}/`, "")}`;
      if (r.denied) checks.push(check("Bucket policy", "fail", `A Deny statement stops cloudtrail.amazonaws.com from ${r.action} (${what}).`));
      else if (r.allowed) checks.push(check("Bucket policy", "pass", `Lets cloudtrail.amazonaws.com ${what} (${r.action}).`));
      else checks.push(check("Bucket policy", "fail", `Doesn't let cloudtrail.amazonaws.com ${what} (${r.action} on ${r.resource}). On AWS, delivery stops; add the statement below.`));
    }
    if (!policyOk) checks.push(check("Emulator", "info", "The emulator checks the bucket policy only when the trail is created: here files may still arrive."));
  }
  checks.push(summary.logging ? check("Logging", "pass", "Logging is on.") : check("Logging", "fail", `Logging is off${status.StopLoggingTime ? ` since ${utc(iso(status.StopLoggingTime) ?? "")}` : ""}: start it to record events. A new trail starts off.`));
  if (summary.latestDeliveryError) checks.push(check("Delivery", "fail", `The last delivery failed: ${summary.latestDeliveryError}.`));
  else if (summary.latestDelivery) checks.push(check("Delivery", "pass", `The newest file arrived at ${utc(summary.latestDelivery)}.`));
  else checks.push(check("Delivery", "info", "Nothing delivered yet: files arrive a few seconds after the calls the trail records."));
  checks.push(check("Events", "info", selectorText(sels)));
  if (t.LogFileValidationEnabled) checks.push(check("Validation", "info", "Log file validation is on, but the emulator delivers no digest files."));
  if (exists)
    checks.push(
      check(
        "Bucket size",
        count >= BUCKET_OBJECT_LIMIT * 0.9 ? "fail" : "info",
        `The bucket holds ${count} of the ${BUCKET_OBJECT_LIMIT.toLocaleString("en-US")} objects the emulator allows in one bucket.${count >= BUCKET_OBJECT_LIMIT * 0.9 ? " Stop logging or empty it: new files will soon be refused." : ""}`,
      ),
    );

  const failed = checks.find((c) => c.result === "fail");
  const verdict = failed
    ? failed.step === "Bucket"
      ? `No delivery: the bucket ${bucket} doesn't exist.`
      : failed.step === "Bucket policy"
        ? `On AWS this trail would deliver nothing: the bucket policy doesn't let CloudTrail write to ${bucket}.`
        : failed.step === "Logging"
          ? "Nothing is recorded: logging is off."
          : failed.step === "Delivery"
            ? `Delivery fails: ${summary.latestDeliveryError}.`
            : `The bucket is nearly full: ${count} of ${BUCKET_OBJECT_LIMIT} objects.`
    : summary.latestDelivery
      ? `Delivering to ${bucket}: the newest file arrived at ${utc(summary.latestDelivery)}.`
      : `Ready to deliver to ${bucket}: no file yet.`;

  return {
    ...summary,
    validation: Boolean(t.LogFileValidationEnabled),
    globalEvents: Boolean(t.IncludeGlobalServiceEvents),
    latestDeliveryAttempt: status.LatestDeliveryAttemptTime || null,
    startTime: iso(status.StartLoggingTime),
    stopTime: iso(status.StopLoggingTime),
    selectors: sels,
    advancedSelectors: selectors.AdvancedEventSelectors?.length ? JSON.stringify(selectors.AdvancedEventSelectors, null, 2) : null,
    verdict,
    checks,
    bucketExists: exists,
    policy: policy ? JSON.stringify(JSON.parse(policy), null, 2) : null,
    neededPolicy: neededPolicyText("cloudtrail", needs),
    policyOk,
    objectCount: count,
    files,
    tags: (tags?.ResourceTagList?.[0]?.TagsList ?? []).map((x) => ({ key: x.Key ?? "", value: x.Value ?? "" })),
  };
}
