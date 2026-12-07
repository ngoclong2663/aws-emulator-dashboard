import "server-only";

import { GetMetricDataCommand } from "@aws-sdk/client-cloudwatch";
import { DescribeKeyCommand, GetKeyPolicyCommand } from "@aws-sdk/client-kms";
import {
  GetSubscriptionAttributesCommand,
  GetTopicAttributesCommand,
  ListSubscriptionsByTopicCommand,
  ListTagsForResourceCommand,
  ListTopicsCommand,
  PublishCommand,
  SetSubscriptionAttributesCommand,
  type Subscription,
  UnsubscribeCommand,
} from "@aws-sdk/client-sns";
import { GetQueueAttributesCommand, GetQueueUrlCommand } from "@aws-sdk/client-sqs";

import type { TAccess } from "@/features/events/types";
import type { TPublishBody, TSubscriptionUpdate } from "@/features/sns/schemas/sns-schemas";
import type { TDeliveryCheck, TKeyAccess, TPublished, TQueueKey, TSubscription, TTag, TTopic, TTopicCounts, TTopicDetails } from "@/features/sns/types";
import { getClients } from "@/server/emulator/clients";
import { accessOf, INVOKE_FUNCTION, SEND_TO_QUEUE } from "@/server/events/access";
import { functionPolicy } from "@/server/events/rules";
import { order, pages } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";

const SNS = "sns.amazonaws.com";
const HOUR_MS = 3_600_000;
/** What SNS needs from a queue's key: to make a data key, and to use it. */
const GENERATE_DATA_KEY = ["kms:generatedatakey", "kms:generatedatakey*", "kms:*", "*"] as const;
const DECRYPT = ["kms:decrypt", "kms:*", "*"] as const;

const nameOf = (arn: string) => arn.split(":").at(-1) ?? arn;
const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
/** The first line: a filter policy error goes on with the parser's position. */
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").replace(/^Invalid parameter: /, "").split("\n")[0].trim();

/** SNS calls a missing topic or subscription NotFound, which the shared mapping takes for an S3 object. */
async function sns<T>(missing: "TOPIC_NOT_FOUND" | "SUBSCRIPTION_NOT_FOUND", work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    if (code === "NotFound" || code === "NotFoundException")
      throw missing === "TOPIC_NOT_FOUND" ? new ApiError(404, missing, "The topic does not exist") : new ApiError(404, missing, "The subscription does not exist");
    if (code === "InvalidParameter" || code === "InvalidParameterException" || code === "InvalidParameterValue" || code === "InvalidParameterValueException")
      throw new ApiError(400, "INVALID_MESSAGE", messageOf(err) || "SNS refused the request");
    throw err;
  }
}

function topicOf(arn: string, a: Record<string, string> | undefined): TTopic {
  return {
    arn,
    name: nameOf(arn),
    fifo: a?.FifoTopic === "true",
    displayName: a?.DisplayName ?? "",
    kmsKeyId: a?.KmsMasterKeyId || null,
    confirmed: Number(a?.SubscriptionsConfirmed ?? 0),
    pending: Number(a?.SubscriptionsPending ?? 0),
  };
}

const attributesOf = async (arn: string) => {
  const { sns: client } = await getClients();
  return (await client.send(new GetTopicAttributesCommand({ TopicArn: arn }))).Attributes;
};

export async function listTopics(): Promise<{ topics: TTopic[] }> {
  const { sns: client } = await getClients();
  const arns = await pages(async (NextToken) => {
    const out = await client.send(new ListTopicsCommand({ NextToken }));
    return { items: out.Topics?.map((t) => t.TopicArn ?? ""), next: out.NextToken };
  });
  // A topic deleted between the two calls is left out.
  const topics = await Promise.all(arns.filter(Boolean).map((arn) => attributesOf(arn).then((a) => topicOf(arn, a), (err: unknown) => (codeOf(err).startsWith("NotFound") ? null : Promise.reject(err)))));
  return { topics: topics.filter((t) => t !== null).sort((x, y) => order(x.name, y.name) || order(x.arn, y.arn)) };
}

/** Whether SNS may use a queue's key: its state, then its policy for both GenerateDataKey and Decrypt. */
async function keyAccess(keyId: string, topicArn: string, accountId: string): Promise<TQueueKey> {
  const { kms } = await getClients();
  let meta;
  try {
    meta = (await kms.send(new DescribeKeyCommand({ KeyId: keyId }))).KeyMetadata;
  } catch (err) {
    if (codeOf(err) === "NotFoundException") return { id: keyId, arn: null, access: "missing" };
    throw err;
  }
  const arn = meta?.Arn ?? null;
  const state = meta?.KeyState;
  const access = async (): Promise<TKeyAccess> => {
    if (state === "Disabled") return "disabled";
    if (state === "PendingDeletion" || state === "PendingReplicaDeletion") return "pending-deletion";
    if (state !== "Enabled") return "unknown";
    if (meta?.KeyManager === "AWS") return "aws-managed";
    const { Policy } = await kms.send(new GetKeyPolicyCommand({ KeyId: meta?.KeyId, PolicyName: "default" }));
    const of = (actions: readonly string[]) => accessOf(Policy, { resourceArn: arn ?? "", ruleArn: topicArn, accountId, actions, service: SNS });
    const both = [of(GENERATE_DATA_KEY), of(DECRYPT)];
    return both.includes("refused") ? "refused" : both.includes("unknown") ? "unknown" : "allowed";
  };
  return { id: keyId, arn, access: await access() };
}

/** A queue of the topic's own account and Region: its policy, and its key. Null for anything else. */
async function queueCheck(queueArn: string, topicArn: string, withKey: boolean): Promise<{ access: TAccess; key: TQueueKey | null } | null> {
  const [, , service, region, accountId, name] = queueArn.split(":");
  const [, , , topicRegion, topicAccount] = topicArn.split(":");
  if (service !== "sqs" || !name || region !== topicRegion || accountId !== topicAccount) return null;
  const { sqs } = await getClients();
  try {
    const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: name }));
    const { Attributes } = await sqs.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["Policy", "KmsMasterKeyId"] }));
    const access = accessOf(Attributes?.Policy, { resourceArn: queueArn, ruleArn: topicArn, accountId, actions: SEND_TO_QUEUE, service: SNS });
    const key = withKey && Attributes?.KmsMasterKeyId ? await keyAccess(Attributes.KmsMasterKeyId, topicArn, accountId) : null;
    return { access, key };
  } catch (err) {
    const code = codeOf(err);
    if (code === "QueueDoesNotExist" || code === "AWS.SimpleQueueService.NonExistentQueue") return { access: "missing", key: null };
    if (code === "AccessDenied" || code === "AccessDeniedException") return { access: "unknown", key: null };
    throw err;
  }
}

/** A function without a version or alias, of the topic's own account and Region. */
async function functionCheck(arn: string, topicArn: string): Promise<TAccess> {
  const parts = arn.split(":");
  const [, , service, region, accountId, kind, name] = parts;
  const [, , , topicRegion, topicAccount] = topicArn.split(":");
  if (service !== "lambda" || kind !== "function" || parts.length !== 7 || !name || region !== topicRegion || accountId !== topicAccount) return null;
  try {
    return accessOf(await functionPolicy(name), { resourceArn: arn, ruleArn: topicArn, accountId, actions: INVOKE_FUNCTION, service: SNS });
  } catch (err) {
    if (codeOf(err) === "ResourceNotFoundException") return "missing";
    throw err;
  }
}

function deadLetterOf(redrive: string | undefined): string | null {
  if (!redrive) return null;
  try {
    const arn = (JSON.parse(redrive) as { deadLetterTargetArn?: unknown } | null)?.deadLetterTargetArn;
    return typeof arn === "string" && arn ? arn : null;
  } catch {
    return null;
  }
}

async function subscriptionOf(s: Subscription, topicArn: string): Promise<TSubscription> {
  const protocol = s.Protocol ?? "";
  const endpoint = s.Endpoint ?? "";
  const confirmed = Boolean(s.SubscriptionArn?.startsWith("arn:"));
  const base: TSubscription = { arn: confirmed ? (s.SubscriptionArn ?? null) : null, protocol, endpoint, pending: !confirmed, raw: false, filterPolicy: null, filterPolicyScope: "MessageAttributes", deadLetterQueueArn: null, check: null };
  if (!confirmed) return base;
  const { sns: client } = await getClients();
  const a = (await client.send(new GetSubscriptionAttributesCommand({ SubscriptionArn: s.SubscriptionArn }))).Attributes ?? {};
  const deadLetterQueueArn = deadLetterOf(a.RedrivePolicy);
  const sub: TSubscription = {
    ...base,
    pending: a.PendingConfirmation === "true",
    raw: a.RawMessageDelivery === "true",
    filterPolicy: a.FilterPolicy || null,
    filterPolicyScope: a.FilterPolicyScope === "MessageBody" ? "MessageBody" : "MessageAttributes",
    deadLetterQueueArn,
  };
  const deadLetterAccess = deadLetterQueueArn ? ((await queueCheck(deadLetterQueueArn, topicArn, false))?.access ?? null) : null;
  let check: TDeliveryCheck | null = null;
  if (protocol === "sqs") {
    const q = await queueCheck(endpoint, topicArn, true);
    check = q ? { access: q.access, key: q.key, deadLetterAccess } : null;
  } else if (protocol === "lambda") {
    const access = await functionCheck(endpoint, topicArn);
    check = access ? { access, key: null, deadLetterAccess } : null;
  }
  return { ...sub, check };
}

const sumOf = (values: number[] | undefined) => (values?.length ? values.reduce((sum, v) => sum + v, 0) : null);

/** The last hour's counts, per topic: SNS counts nothing per subscription. Null when the emulator recorded none. */
async function countsOf(name: string): Promise<TTopicCounts> {
  const { cloudwatch } = await getClients();
  const now = Date.now();
  const metric = (Id: string, MetricName: string) => ({ Id, MetricStat: { Metric: { Namespace: "AWS/SNS", MetricName, Dimensions: [{ Name: "TopicName", Value: name }] }, Period: 60, Stat: "Sum" } });
  try {
    const out = await cloudwatch.send(
      new GetMetricDataCommand({
        StartTime: new Date(now - HOUR_MS),
        EndTime: new Date(now + 60_000),
        MetricDataQueries: [metric("published", "NumberOfMessagesPublished"), metric("delivered", "NumberOfNotificationsDelivered"), metric("failed", "NumberOfNotificationsFailed")],
      }),
    );
    const total = (id: string) => sumOf(out.MetricDataResults?.find((r) => r.Id === id)?.Values);
    return { published: total("published"), delivered: total("delivered"), failed: total("failed") };
  } catch {
    return { published: null, delivered: null, failed: null };
  }
}

export function getTopic(arn: string): Promise<TTopicDetails> {
  return sns("TOPIC_NOT_FOUND", async () => {
    const { sns: client } = await getClients();
    const a = await attributesOf(arn);
    const [subs, tags, counts] = await Promise.all([
      pages(async (NextToken) => {
        const out = await client.send(new ListSubscriptionsByTopicCommand({ TopicArn: arn, NextToken }));
        return { items: out.Subscriptions, next: out.NextToken };
      }),
      client.send(new ListTagsForResourceCommand({ ResourceArn: arn })).then((o) => o.Tags ?? []),
      countsOf(nameOf(arn)),
    ]);
    const subscriptions = await Promise.all(subs.map((s) => subscriptionOf(s, arn)));
    return {
      ...topicOf(arn, a),
      contentBasedDeduplication: a?.ContentBasedDeduplication === "true",
      policy: a?.Policy || null,
      tags: tags.map((t): TTag => ({ key: t.Key ?? "", value: t.Value ?? "" })).sort((x, y) => order(x.key, y.key)),
      subscriptions: subscriptions.sort((x, y) => order(x.protocol, y.protocol) || order(x.endpoint, y.endpoint) || order(x.arn ?? "", y.arn ?? "")),
      counts,
    };
  });
}

export function publish(body: TPublishBody): Promise<TPublished> {
  return sns("TOPIC_NOT_FOUND", async () => {
    const { sns: client } = await getClients();
    const out = await client.send(
      new PublishCommand({
        TopicArn: body.topicArn,
        Message: body.message,
        Subject: body.subject || undefined,
        MessageAttributes: body.attributes.length ? Object.fromEntries(body.attributes.map((x) => [x.name, { DataType: x.type, StringValue: x.type === "Number" ? x.value.trim() : x.value }])) : undefined,
        MessageGroupId: body.groupId || undefined,
        MessageDeduplicationId: body.deduplicationId || undefined,
      }),
    );
    return { messageId: out.MessageId ?? "", sequenceNumber: out.SequenceNumber ?? null };
  });
}

async function existing(arn: string) {
  const { sns: client } = await getClients();
  await client.send(new GetSubscriptionAttributesCommand({ SubscriptionArn: arn }));
  return client;
}

/**
 * One attribute at a time, as SNS takes them, the filter policy first: it is the one SNS may refuse. An empty filter
 * policy removes it. A dead-letter queue can be set or changed, not removed: the emulator refuses an empty one (measured).
 */
export function updateSubscription(body: TSubscriptionUpdate): Promise<{ arn: string }> {
  return sns("SUBSCRIPTION_NOT_FOUND", async () => {
    const client = await existing(body.arn);
    const set = (AttributeName: string, AttributeValue: string) => client.send(new SetSubscriptionAttributesCommand({ SubscriptionArn: body.arn, AttributeName, AttributeValue }));
    if (body.filterPolicy !== undefined) await set("FilterPolicy", body.filterPolicy);
    if (body.filterPolicyScope !== undefined) await set("FilterPolicyScope", body.filterPolicyScope);
    if (body.deadLetterQueueArn !== undefined) await set("RedrivePolicy", JSON.stringify({ deadLetterTargetArn: body.deadLetterQueueArn }));
    if (body.raw !== undefined) await set("RawMessageDelivery", String(body.raw));
    return { arn: body.arn };
  });
}

export function unsubscribe(arn: string): Promise<void> {
  return sns("SUBSCRIPTION_NOT_FOUND", async () => {
    const client = await existing(arn);
    await client.send(new UnsubscribeCommand({ SubscriptionArn: arn }));
  });
}
