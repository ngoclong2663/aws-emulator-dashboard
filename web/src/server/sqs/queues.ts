import "server-only";

import {
  CreateQueueCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  ListMessageMoveTasksCommand,
  ListQueuesCommand,
  ListQueueTagsCommand,
  PurgeQueueCommand,
  StartMessageMoveTaskCommand,
} from "@aws-sdk/client-sqs";

import type { TCreateQueueBody } from "@/features/sqs/schemas/sqs-schemas";
import type { TMoveTask, TQueueDetails, TQueueSummary } from "@/features/sqs/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

type TAttributes = Record<string, string>;

const nameFromUrl = (url: string) => url.slice(url.lastIndexOf("/") + 1);
const nameFromArn = (arn: string) => arn.slice(arn.lastIndexOf(":") + 1);
const num = (value: string | undefined) => (value ? Number(value) : 0);
const isoFromEpoch = (value: string | undefined) => (value ? new Date(Number(value) * 1000).toISOString() : null);

function redrive(attributes: TAttributes): { dlqArn: string; maxReceiveCount: number } | null {
  if (!attributes.RedrivePolicy) return null;
  try {
    const policy = JSON.parse(attributes.RedrivePolicy) as { deadLetterTargetArn?: string; maxReceiveCount?: number | string };
    return policy.deadLetterTargetArn ? { dlqArn: policy.deadLetterTargetArn, maxReceiveCount: Number(policy.maxReceiveCount ?? 0) } : null;
  } catch {
    return null;
  }
}

function summarize(url: string, attributes: TAttributes, all: { arn: string; attributes: TAttributes; name: string }[]): TQueueSummary {
  const arn = attributes.QueueArn ?? "";
  const dlq = redrive(attributes);
  return {
    name: nameFromUrl(url),
    url,
    arn,
    type: attributes.FifoQueue === "true" ? "fifo" : "standard",
    available: num(attributes.ApproximateNumberOfMessages),
    inFlight: num(attributes.ApproximateNumberOfMessagesNotVisible),
    delayed: num(attributes.ApproximateNumberOfMessagesDelayed),
    createdAt: isoFromEpoch(attributes.CreatedTimestamp),
    deadLetterQueue: dlq ? nameFromArn(dlq.dlqArn) : null,
    sourceQueues: all.filter((q) => redrive(q.attributes)?.dlqArn === arn).map((q) => q.name),
  };
}

export async function queueUrl(name: string): Promise<string> {
  const { sqs } = await getClients();
  const out = await sqs.send(new GetQueueUrlCommand({ QueueName: name }));
  if (!out.QueueUrl) throw new ApiError(404, "QUEUE_NOT_FOUND", "The queue does not exist");
  return out.QueueUrl;
}

async function attributesOf(url: string): Promise<TAttributes> {
  const { sqs } = await getClients();
  const out = await sqs.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["All"] }));
  return out.Attributes ?? {};
}

async function allQueues(): Promise<{ url: string; name: string; arn: string; attributes: TAttributes }[]> {
  const { sqs } = await getClients();
  const urls: string[] = [];
  let token: string | undefined;
  do {
    const page = await sqs.send(new ListQueuesCommand({ NextToken: token, MaxResults: 1000 }));
    urls.push(...(page.QueueUrls ?? []));
    token = page.NextToken;
  } while (token);
  const withAttributes = await Promise.all(
    // A queue deleted between List and GetQueueAttributes is skipped.
    urls.map(async (url) => ({ url, attributes: await attributesOf(url).catch(() => null) })),
  );
  return withAttributes
    .filter((q): q is { url: string; attributes: TAttributes } => q.attributes !== null)
    .map((q) => ({ ...q, name: nameFromUrl(q.url), arn: q.attributes.QueueArn ?? "" }));
}

export async function listQueues(): Promise<TQueueSummary[]> {
  const all = await allQueues();
  return all.map((q) => summarize(q.url, q.attributes, all)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getQueue(name: string): Promise<TQueueDetails> {
  const { sqs } = await getClients();
  const url = await queueUrl(name);
  const [attributes, tags, all] = await Promise.all([
    attributesOf(url),
    sqs.send(new ListQueueTagsCommand({ QueueUrl: url })).then((o) => o.Tags ?? {}),
    allQueues(),
  ]);
  const dlq = redrive(attributes);
  return {
    ...summarize(url, attributes, all),
    visibilityTimeout: num(attributes.VisibilityTimeout),
    retentionSeconds: num(attributes.MessageRetentionPeriod),
    delaySeconds: num(attributes.DelaySeconds),
    maxMessageBytes: num(attributes.MaximumMessageSize),
    receiveWaitSeconds: num(attributes.ReceiveMessageWaitTimeSeconds),
    contentBasedDeduplication: attributes.ContentBasedDeduplication === "true",
    maxReceiveCount: dlq?.maxReceiveCount ?? null,
    tags,
  };
}

export async function createQueue(body: TCreateQueueBody): Promise<{ name: string; url: string }> {
  const { sqs } = await getClients();
  const attributes: TAttributes = {
    VisibilityTimeout: String(body.visibilityTimeout),
    MessageRetentionPeriod: String(body.retentionSeconds),
    DelaySeconds: String(body.delaySeconds),
  };
  if (body.fifo) {
    attributes.FifoQueue = "true";
    attributes.ContentBasedDeduplication = String(body.contentBasedDeduplication);
  }
  if (body.deadLetterQueue) {
    const dlqAttributes = await attributesOf(await queueUrl(body.deadLetterQueue));
    if ((dlqAttributes.FifoQueue === "true") !== body.fifo) {
      throw new ApiError(400, "VALIDATION_FAILED", "A dead-letter queue must be the same type (standard or FIFO) as its source queue", {
        fields: { deadLetterQueue: ["Pick a queue of the same type"] },
      });
    }
    attributes.RedrivePolicy = JSON.stringify({ deadLetterTargetArn: dlqAttributes.QueueArn, maxReceiveCount: body.maxReceiveCount });
  }
  const out = await sqs.send(new CreateQueueCommand({ QueueName: body.name, Attributes: attributes }));
  return { name: body.name, url: out.QueueUrl ?? "" };
}

export async function deleteQueue(name: string): Promise<void> {
  const { sqs } = await getClients();
  await sqs.send(new DeleteQueueCommand({ QueueUrl: await queueUrl(name) }));
}

export async function purgeQueue(name: string): Promise<void> {
  const { sqs } = await getClients();
  await sqs.send(new PurgeQueueCommand({ QueueUrl: await queueUrl(name) }));
}

/** Moves messages from this dead-letter queue back to their source queues. */
export async function startRedrive(name: string): Promise<{ taskHandle: string }> {
  const { sqs } = await getClients();
  const attributes = await attributesOf(await queueUrl(name));
  const out = await sqs.send(new StartMessageMoveTaskCommand({ SourceArn: attributes.QueueArn }));
  return { taskHandle: out.TaskHandle ?? "" };
}

export async function redriveStatus(name: string): Promise<{ task: TMoveTask | null }> {
  const { sqs } = await getClients();
  const attributes = await attributesOf(await queueUrl(name));
  const out = await sqs.send(new ListMessageMoveTasksCommand({ SourceArn: attributes.QueueArn, MaxResults: 1 }));
  const task = out.Results?.[0];
  return {
    task: task
      ? {
          status: task.Status ?? "UNKNOWN",
          moved: task.ApproximateNumberOfMessagesMoved ?? 0,
          toMove: task.ApproximateNumberOfMessagesToMove ?? null,
          startedAt: task.StartedTimestamp ? new Date(task.StartedTimestamp).toISOString() : null,
          failureReason: task.FailureReason ?? null,
        }
      : null,
  };
}
