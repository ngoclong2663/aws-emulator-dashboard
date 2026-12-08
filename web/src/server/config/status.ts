import "server-only";

import {
  DescribeConfigRulesCommand,
  DescribeConfigurationRecordersCommand,
  DescribeConfigurationRecorderStatusCommand,
  DescribeDeliveryChannelsCommand,
  GetDiscoveredResourceCountsCommand,
  ListDiscoveredResourcesCommand,
  type ResourceType,
} from "@aws-sdk/client-config-service";
import { GetRoleCommand } from "@aws-sdk/client-iam";
import { GetBucketPolicyCommand, HeadBucketCommand } from "@aws-sdk/client-s3";

import { RECORDED_TYPES, typeLabel } from "@/features/config/lib/rules";
import type { TChannel, TCheck, TConfigStatus, TRecorder, TTypeCount } from "@/features/config/types";
import { checkPolicy, neededPolicyText, needsOf } from "@/server/cloudtrail/policy";
import { accountId, codeOf, utc } from "@/server/cloudtrail/shared";
import { getClients } from "@/server/emulator/clients";

import { check, config, iso } from "./shared";

export async function recorderOf(): Promise<TRecorder | null> {
  const { configservice } = await getClients();
  const [list, status] = await Promise.all([
    config(() => configservice.send(new DescribeConfigurationRecordersCommand({}))),
    config(() => configservice.send(new DescribeConfigurationRecorderStatusCommand({}))),
  ]);
  const r = list.ConfigurationRecorders?.[0];
  if (!r) return null;
  const s = status.ConfigurationRecordersStatus?.find((x) => x.name === r.name);
  const roleArn = r.roleARN ?? "";
  return {
    name: r.name ?? "default",
    roleArn,
    roleName: roleArn.split("/").pop() ?? roleArn,
    allSupported: Boolean(r.recordingGroup?.allSupported),
    types: r.recordingGroup?.resourceTypes ?? [],
    recording: Boolean(s?.recording),
    lastStatus: s?.lastStatus ?? null,
    lastError: s?.lastErrorMessage || null,
    lastStart: iso(s?.lastStartTime),
    lastStop: iso(s?.lastStopTime),
  };
}

export async function channelOf(): Promise<TChannel | null> {
  const { configservice } = await getClients();
  const c = (await config(() => configservice.send(new DescribeDeliveryChannelsCommand({})))).DeliveryChannels?.[0];
  return c ? { name: c.name ?? "default", bucket: c.s3BucketName ?? "", prefix: c.s3KeyPrefix || null, topicArn: c.snsTopicARN || null } : null;
}

/**
 * Resources recorded, by type. Counted from ListDiscoveredResources: the emulator's
 * GetDiscoveredResourceCounts says 0 while the recorder is stopped, though the resources stay.
 */
export async function countsOf(): Promise<TTypeCount[]> {
  const { configservice } = await getClients();
  const r = await config(() => configservice.send(new GetDiscoveredResourceCountsCommand({})));
  const types = [...new Set([...RECORDED_TYPES, ...(r.resourceCounts ?? []).map((c) => c.resourceType ?? "").filter(Boolean)])];
  const counts = await Promise.all(
    types.map(async (type) => {
      let count = 0;
      let token: string | undefined;
      do {
        const page = await config(() => configservice.send(new ListDiscoveredResourcesCommand({ resourceType: type as ResourceType, nextToken: token })));
        count += page.resourceIdentifiers?.length ?? 0;
        token = page.nextToken || undefined;
      } while (token);
      return { type, label: typeLabel(type), count };
    }),
  );
  return counts.filter((c) => c.count > 0 || (RECORDED_TYPES as readonly string[]).includes(c.type)).sort((a, b) => a.type.localeCompare(b.type));
}

/** Does the role exist, and does it trust config.amazonaws.com? */
async function roleCheck(roleArn: string): Promise<TCheck> {
  const { iam } = await getClients();
  const name = roleArn.split("/").pop() ?? roleArn;
  try {
    const role = (await iam.send(new GetRoleCommand({ RoleName: name }))).Role;
    const trust = decodeURIComponent(role?.AssumeRolePolicyDocument ?? "");
    return trust.includes("config.amazonaws.com")
      ? check("Role", "pass", `The role ${name} trusts config.amazonaws.com.`)
      : check("Role", "fail", `The role ${name} doesn't trust config.amazonaws.com: Config can't use it. Add the service to its trust policy.`);
  } catch (err) {
    if (codeOf(err) === "NoSuchEntity" || codeOf(err) === "NoSuchEntityException")
      return check("Role", "fail", `The role ${name} doesn't exist. The emulator accepts it for the recorder, then refuses the delivery channel ("unable to assume role").`);
    throw err;
  }
}

async function bucketCheck(c: TChannel, account: string): Promise<{ checks: TCheck[]; ok: boolean; needed: string }> {
  const { s3 } = await getClients();
  const needs = needsOf("config", c.bucket, c.prefix ?? "", account);
  const needed = neededPolicyText("config", needs);
  try {
    await s3.send(new HeadBucketCommand({ Bucket: c.bucket }));
  } catch {
    return { checks: [check("Bucket", "fail", `The channel's bucket ${c.bucket} doesn't exist: Config can't deliver.`)], ok: false, needed };
  }
  let policy: string | null = null;
  try {
    policy = (await s3.send(new GetBucketPolicyCommand({ Bucket: c.bucket }))).Policy ?? null;
  } catch (err) {
    if (codeOf(err) !== "NoSuchBucketPolicy") throw err;
  }
  const results = checkPolicy(policy, "config", needs);
  const ok = results.every((r) => r.allowed && !r.denied);
  const missing = results.filter((r) => !r.allowed || r.denied).map((r) => r.action);
  return {
    checks: [
      check("Bucket", "pass", `The channel delivers to ${c.bucket}${c.prefix ? `/${c.prefix}` : ""}.`),
      ok
        ? check("Bucket policy", "pass", "Lets config.amazonaws.com read the bucket's ACL and write its files.")
        : check("Bucket policy", "fail", `Doesn't let config.amazonaws.com ${missing.join(" and ")}. The emulator checks it when the channel is set; AWS stops delivering as soon as it's wrong.`),
    ],
    ok,
    needed,
  };
}

export async function getStatus(): Promise<TConfigStatus> {
  const { configservice } = await getClients();
  const [recorder, channel, counts, rules, account] = await Promise.all([
    recorderOf(),
    channelOf(),
    countsOf(),
    config(() => configservice.send(new DescribeConfigRulesCommand({}))),
    accountId(),
  ]);
  const checks: TCheck[] = [];
  let neededPolicy: string | null = null;
  let policyOk: boolean | null = null;
  if (!recorder) checks.push(check("Recorder", "fail", "No configuration recorder: Config records nothing. Set one up with a role and a bucket."));
  else {
    checks.push(check("Recorder", "pass", `The recorder ${recorder.name} records ${recorder.allSupported ? "every supported type" : recorder.types.map(typeLabel).join(", ") || "nothing"}.`));
    checks.push(await roleCheck(recorder.roleArn));
  }
  if (!channel) checks.push(check("Delivery channel", "fail", "No delivery channel: the recorder can't start without one."));
  else {
    const b = await bucketCheck(channel, account);
    checks.push(...b.checks);
    neededPolicy = b.needed;
    policyOk = b.ok;
  }
  if (recorder) checks.push(recorder.recording ? check("Recording", "pass", `Recording since ${recorder.lastStart ? utc(recorder.lastStart) : "it started"}.`) : check("Recording", "fail", "The recorder is stopped: changes aren't recorded. Start it."));
  if (recorder?.lastError) checks.push(check("Last error", "fail", recorder.lastError));
  const recorded = RECORDED_TYPES.map((t) => `${counts.find((c) => c.type === t)?.count ?? 0} ${typeLabel(t)}${(counts.find((c) => c.type === t)?.count ?? 0) === 1 ? "" : "s"}`);
  checks.push(check("Emulator", "info", `The emulator records only S3 buckets and SQS queues: ${recorded.join(" and ")} so far.`));
  if (recorder?.recording)
    checks.push(check("Event history", "info", "While recording, the emulator reads every bucket and queue about twice a second. Those calls push other events out of CloudTrail's event history, which keeps about 20,000."));

  const failed = checks.find((c) => c.result === "fail");
  const verdict = !recorder
    ? "Config isn't set up: no recorder."
    : failed
      ? failed.step === "Recording"
        ? "Config is set up, but the recorder is stopped."
        : `Config can't record as it should: ${failed.text.charAt(0).toLowerCase()}${failed.text.slice(1)}`
      : `Config is recording ${counts.reduce((n, c) => n + c.count, 0)} resources, with ${(rules.ConfigRules ?? []).length} rules.`;
  return { recorder, channel, counts, ruleCount: (rules.ConfigRules ?? []).length, verdict, checks, neededPolicy, policyOk };
}
