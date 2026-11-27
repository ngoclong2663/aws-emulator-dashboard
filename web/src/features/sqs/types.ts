/** Shapes returned by `/api/v1/sqs/...`. Mirrors the contract in pdm/epic5_sqs_explorer. */

export type TQueueType = "standard" | "fifo";

export type TQueueSummary = {
  name: string;
  url: string;
  arn: string;
  type: TQueueType;
  available: number;
  inFlight: number;
  delayed: number;
  createdAt: string | null;
  /** The DLQ this queue sends failed messages to. */
  deadLetterQueue: string | null;
  /** Queues that send their failed messages here (so this queue is a DLQ). */
  sourceQueues: string[];
};

export type TQueueDetails = TQueueSummary & {
  visibilityTimeout: number;
  retentionSeconds: number;
  delaySeconds: number;
  maxMessageBytes: number;
  receiveWaitSeconds: number;
  contentBasedDeduplication: boolean;
  maxReceiveCount: number | null;
  tags: Record<string, string>;
};

export type TMessageAttribute = { name: string; type: string; value: string };

export type TMessage = {
  messageId: string;
  receiptHandle: string;
  body: string;
  attributes: TMessageAttribute[];
  receiveCount: number;
  sentAt: string | null;
  firstReceivedAt: string | null;
  groupId: string | null;
  deduplicationId: string | null;
};

export type TReceiveResponse = { messages: TMessage[] };
export type TSendResponse = { messageId: string; sequenceNumber: string | null };

export type TMoveTask = {
  status: string;
  moved: number;
  toMove: number | null;
  startedAt: string | null;
  failureReason: string | null;
};
export type TRedriveStatus = { task: TMoveTask | null };
