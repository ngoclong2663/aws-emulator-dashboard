import "server-only";

import { GetAccountPasswordPolicyCommand } from "@aws-sdk/client-iam";
import { GetBucketEncryptionCommand, GetBucketTaggingCommand, GetBucketVersioningCommand } from "@aws-sdk/client-s3";
import { GetQueueUrlCommand, ListQueueTagsCommand } from "@aws-sdk/client-sqs";

import { getClients } from "@/server/emulator/clients";
import { codeOf } from "@/server/cloudtrail/shared";

import { nameOf } from "./shared";

/**
 * What decided a managed rule's result for one resource, read from the resource itself.
 * Config's results carry no annotation in the emulator, so the console reads the setting.
 */

async function bucketTags(bucket: string): Promise<Record<string, string>> {
  const { s3 } = await getClients();
  try {
    const r = await s3.send(new GetBucketTaggingCommand({ Bucket: bucket }));
    return Object.fromEntries((r.TagSet ?? []).map((t) => [t.Key ?? "", t.Value ?? ""]));
  } catch (err) {
    if (codeOf(err) === "NoSuchTagSet") return {};
    throw err;
  }
}

async function queueTags(id: string): Promise<Record<string, string>> {
  const { sqs } = await getClients();
  const url = id.startsWith("http") ? id : (await sqs.send(new GetQueueUrlCommand({ QueueName: id }))).QueueUrl;
  return (await sqs.send(new ListQueueTagsCommand({ QueueUrl: url }))).Tags ?? {};
}

function tagsReason(tags: Record<string, string>, params: Record<string, string>): string {
  const parts: string[] = [];
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const key = params[`tag${n}Key`];
    if (!key) continue;
    const allowed = (params[`tag${n}Value`] ?? "")
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);
    if (!Object.hasOwn(tags, key)) parts.push(`No tag ${key}`);
    else if (allowed.length && !allowed.includes(tags[key])) parts.push(`${key} = ${tags[key] || "(empty)"}, not ${allowed.join(" or ")}`);
    else parts.push(`Has ${key} = ${tags[key] || "(empty)"}`);
  }
  return parts.length ? `${parts.join("; ")}.` : "The rule names no tag (tag1Key is missing).";
}

const PASSWORD_DEFAULTS = { MinimumPasswordLength: 14, PasswordReusePrevention: 24, MaxPasswordAge: 90 };

async function passwordReason(params: Record<string, string>): Promise<string> {
  const { iam } = await getClients();
  let p;
  try {
    p = (await iam.send(new GetAccountPasswordPolicyCommand({}))).PasswordPolicy;
  } catch (err) {
    if (codeOf(err) === "NoSuchEntity" || codeOf(err) === "NoSuchEntityException") return "The account has no password policy.";
    throw err;
  }
  if (!p) return "The account has no password policy.";
  const want = (key: string, fallback: boolean) => (params[key] ? params[key].toLowerCase() === "true" : fallback);
  const num = (key: keyof typeof PASSWORD_DEFAULTS) => Number(params[key] || PASSWORD_DEFAULTS[key]);
  const misses: string[] = [];
  if (want("RequireUppercaseCharacters", true) && !p.RequireUppercaseCharacters) misses.push("no upper case required");
  if (want("RequireLowercaseCharacters", true) && !p.RequireLowercaseCharacters) misses.push("no lower case required");
  if (want("RequireSymbols", true) && !p.RequireSymbols) misses.push("no symbols required");
  if (want("RequireNumbers", true) && !p.RequireNumbers) misses.push("no numbers required");
  if ((p.MinimumPasswordLength ?? 0) < num("MinimumPasswordLength")) misses.push(`minimum length ${p.MinimumPasswordLength ?? 0}, under ${num("MinimumPasswordLength")}`);
  if ((p.PasswordReusePrevention ?? 0) < num("PasswordReusePrevention")) misses.push(`remembers ${p.PasswordReusePrevention ?? 0} old passwords, under ${num("PasswordReusePrevention")}`);
  if (!p.MaxPasswordAge || p.MaxPasswordAge > num("MaxPasswordAge")) misses.push(p.MaxPasswordAge ? `passwords last ${p.MaxPasswordAge} days, over ${num("MaxPasswordAge")}` : "passwords never expire");
  return misses.length ? `The password policy falls short: ${misses.join(", ")}.` : "The password policy meets every setting of the rule.";
}

export async function reasonOf(identifier: string, type: string, id: string, params: Record<string, string>): Promise<string | null> {
  const { s3 } = await getClients();
  try {
    if (identifier === "S3_BUCKET_VERSIONING_ENABLED" && type === "AWS::S3::Bucket") {
      const status = (await s3.send(new GetBucketVersioningCommand({ Bucket: id }))).Status;
      return status === "Enabled" ? "Versioning is on." : status === "Suspended" ? "Versioning is suspended: new objects keep no old versions." : "Versioning was never turned on.";
    }
    if (identifier === "S3_BUCKET_SERVER_SIDE_ENCRYPTION_ENABLED" && type === "AWS::S3::Bucket") {
      try {
        const rules = (await s3.send(new GetBucketEncryptionCommand({ Bucket: id }))).ServerSideEncryptionConfiguration?.Rules ?? [];
        const algo = rules[0]?.ApplyServerSideEncryptionByDefault?.SSEAlgorithm;
        return algo ? `Default encryption: ${algo === "AES256" ? "SSE-S3 (AES256)" : algo}.` : "No default encryption.";
      } catch (err) {
        if (codeOf(err) === "ServerSideEncryptionConfigurationNotFoundError") return "No default encryption.";
        throw err;
      }
    }
    if (identifier === "REQUIRED_TAGS") {
      if (type === "AWS::S3::Bucket") return tagsReason(await bucketTags(id), params);
      if (type === "AWS::SQS::Queue") return tagsReason(await queueTags(id), params);
    }
    if (identifier === "IAM_PASSWORD_POLICY") return await passwordReason(params);
  } catch {
    return `The console couldn't read ${nameOf(type, id)} to say why.`;
  }
  return null;
}
