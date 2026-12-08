import "server-only";

import { CreateTrailCommand, DeleteTrailCommand, PutEventSelectorsCommand, StartLoggingCommand, StopLoggingCommand, UpdateTrailCommand } from "@aws-sdk/client-cloudtrail";
import { GetBucketPolicyCommand, PutBucketPolicyCommand } from "@aws-sdk/client-s3";

import type { TBucketPolicyBody, TLoggingBody, TSelectorsBody, TTrailBody } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import type { TPolicyResult } from "@/features/cloudtrail/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { mergePolicy, neededPolicyText, needsOf } from "./policy";
import { accountId, codeOf, messageOf, trail } from "./shared";

/** A refused bucket policy comes back with the statements the service needs. */
async function withPolicyDetails<T>(service: "cloudtrail" | "config", bucket: string, prefix: string, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof ApiError && err.code === "BUCKET_POLICY_MISSING") {
      const needed = neededPolicyText(service, needsOf(service, bucket, prefix, await accountId()));
      throw new ApiError(400, "BUCKET_POLICY_MISSING", err.message, { bucket, service, needed });
    }
    throw err;
  }
}

export async function putTrail(b: TTrailBody): Promise<{ name: string; arn: string }> {
  const { cloudtrail } = await getClients();
  const input = { Name: b.name, S3BucketName: b.bucket, S3KeyPrefix: b.prefix || undefined, IsMultiRegionTrail: b.multiRegion, EnableLogFileValidation: b.validation };
  const r = await withPolicyDetails("cloudtrail", b.bucket, b.prefix, () =>
    b.update ? trail(() => cloudtrail.send(new UpdateTrailCommand({ ...input, S3KeyPrefix: b.prefix }))) : trail(() => cloudtrail.send(new CreateTrailCommand(input))),
  );
  const arn = r.TrailARN ?? "";
  if (!b.update && b.logging) await trail(() => cloudtrail.send(new StartLoggingCommand({ Name: arn || b.name })));
  return { name: b.name, arn };
}

export async function deleteTrail(name: string): Promise<void> {
  const { cloudtrail } = await getClients();
  await trail(() => cloudtrail.send(new DeleteTrailCommand({ Name: name })));
}

export async function setLogging(b: TLoggingBody): Promise<void> {
  const { cloudtrail } = await getClients();
  await trail(() => cloudtrail.send(b.on ? new StartLoggingCommand({ Name: b.name }) : new StopLoggingCommand({ Name: b.name })));
}

export async function putSelectors(b: TSelectorsBody): Promise<void> {
  const { cloudtrail } = await getClients();
  const DataResources = b.dataBuckets.length ? [{ Type: "AWS::S3::Object", Values: b.dataBuckets.map((x) => `arn:aws:s3:::${x}/`) }] : undefined;
  if (!b.management && !DataResources) throw new ApiError(400, "VALIDATION_FAILED", "Record management events, data events, or both", { fields: { management: ["Record management events, data events, or both"] } });
  await trail(() => cloudtrail.send(new PutEventSelectorsCommand({ TrailName: b.name, EventSelectors: [{ ReadWriteType: b.readWrite, IncludeManagementEvents: b.management, DataResources }] })));
}

/** Adds the statements CloudTrail or Config needs to the bucket's policy, keeping the others. */
export async function addBucketPolicy(b: TBucketPolicyBody): Promise<TPolicyResult> {
  const { s3 } = await getClients();
  let current: string | null = null;
  try {
    current = (await s3.send(new GetBucketPolicyCommand({ Bucket: b.bucket }))).Policy ?? null;
  } catch (err) {
    const code = codeOf(err);
    if (code === "NoSuchBucket") throw new ApiError(404, "BUCKET_NOT_FOUND", "The bucket does not exist");
    if (code !== "NoSuchBucketPolicy") throw err;
  }
  const { text, added } = mergePolicy(current, b.service, needsOf(b.service, b.bucket, b.prefix, await accountId()));
  if (added) {
    try {
      await s3.send(new PutBucketPolicyCommand({ Bucket: b.bucket, Policy: text }));
    } catch (err) {
      throw new ApiError(400, "AWS_VALIDATION_ERROR", messageOf(err) || "S3 refused the policy");
    }
  }
  return { bucket: b.bucket, policy: text, added };
}

export { withPolicyDetails };
