import "server-only";

import {
  DeleteMessageBatchCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  type MessageAttributeValue,
} from "@aws-sdk/client-sqs";

import type { TReceiveBody, TSendMessageBody } from "@/features/sqs/schemas/sqs-schemas";
import type { TMessage, TSendResponse } from "@/features/sqs/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { queueUrl } from "./queues";

const isoFromMillis = (value: string | undefined) => (value ? new Date(Number(value)).toISOString() : null);

export async function sendMessage(name: string, body: TSendMessageBody): Promise<TSendResponse> {
  const { sqs } = await getClients();
  const fifo = name.endsWith(".fifo");
  if (fifo && !body.groupId) {
    throw new ApiError(400, "VALIDATION_FAILED", "FIFO queues need a message group ID", { fields: { groupId: ["Enter a message group ID"] } });
  }
  const attributes: Record<string, MessageAttributeValue> = Object.fromEntries(
    body.attributes.map((a) => [a.name, { DataType: a.type, StringValue: a.value }]),
  );
  const out = await sqs.send(
    new SendMessageCommand({
      QueueUrl: await queueUrl(name),
      MessageBody: body.body,
      MessageAttributes: body.attributes.length ? attributes : undefined,
      // FIFO queues take no per-message delay.
      DelaySeconds: fifo ? undefined : body.delaySeconds,
      MessageGroupId: fifo ? body.groupId : undefined,
      MessageDeduplicationId: fifo && body.deduplicationId ? body.deduplicationId : undefined,
    }),
  );
  return { messageId: out.MessageId ?? "", sequenceNumber: out.SequenceNumber ?? null };
}

/** Receiving hides the messages for the visibility timeout and counts a receive. */
export async function receiveMessages(name: string, input: TReceiveBody): Promise<{ messages: TMessage[] }> {
  const { sqs } = await getClients();
  const out = await sqs.send(
    new ReceiveMessageCommand({
      QueueUrl: await queueUrl(name),
      MaxNumberOfMessages: input.max,
      VisibilityTimeout: input.visibilityTimeout,
      WaitTimeSeconds: input.waitSeconds,
      MessageAttributeNames: ["All"],
      MessageSystemAttributeNames: ["All"],
    }),
  );
  return {
    messages: (out.Messages ?? []).map((m) => ({
      messageId: m.MessageId ?? "",
      receiptHandle: m.ReceiptHandle ?? "",
      body: m.Body ?? "",
      attributes: Object.entries(m.MessageAttributes ?? {}).map(([attrName, v]) => ({
        name: attrName,
        type: v.DataType ?? "String",
        value: v.StringValue ?? "",
      })),
      receiveCount: Number(m.Attributes?.ApproximateReceiveCount ?? 0),
      sentAt: isoFromMillis(m.Attributes?.SentTimestamp),
      firstReceivedAt: isoFromMillis(m.Attributes?.ApproximateFirstReceiveTimestamp),
      groupId: m.Attributes?.MessageGroupId ?? null,
      deduplicationId: m.Attributes?.MessageDeduplicationId ?? null,
    })),
  };
}

export async function deleteMessages(name: string, receiptHandles: string[]): Promise<{ deleted: number; failed: number }> {
  const { sqs } = await getClients();
  const url = await queueUrl(name);
  let deleted = 0;
  let failed = 0;
  for (let i = 0; i < receiptHandles.length; i += 10) {
    const batch = receiptHandles.slice(i, i + 10);
    const out = await sqs.send(
      new DeleteMessageBatchCommand({ QueueUrl: url, Entries: batch.map((handle, j) => ({ Id: String(j), ReceiptHandle: handle })) }),
    );
    deleted += out.Successful?.length ?? 0;
    failed += out.Failed?.length ?? 0;
  }
  return { deleted, failed };
}
