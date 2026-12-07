import type { TAccess } from "@/features/events/types";

export type TTopic = {
  arn: string;
  name: string;
  fifo: boolean;
  displayName: string;
  /** The key that encrypts messages at rest, as set (ID, ARN or alias), or null. */
  kmsKeyId: string | null;
  confirmed: number;
  pending: number;
};

/**
 * Whether SNS may use the key of an encrypted queue. "aws-managed": AWS refuses (its policy can't let SNS in), the
 * emulator delivers (measured). "unknown": the key policy holds what the console doesn't evaluate.
 */
export type TKeyAccess = "allowed" | "refused" | "unknown" | "disabled" | "pending-deletion" | "aws-managed" | "missing";

export type TQueueKey = { id: string; arn: string | null; access: TKeyAccess };

/** Null for what isn't checked: email, HTTP, SMS, another account. */
export type TDeliveryCheck = {
  /** The queue policy, or the function's permission. */
  access: TAccess;
  /** The queue's key, when it is encrypted with KMS. */
  key: TQueueKey | null;
  deadLetterAccess: TAccess;
};

export type TSubscription = {
  /** Null while pending confirmation. */
  arn: string | null;
  protocol: string;
  endpoint: string;
  pending: boolean;
  raw: boolean;
  filterPolicy: string | null;
  filterPolicyScope: "MessageAttributes" | "MessageBody";
  deadLetterQueueArn: string | null;
  check: TDeliveryCheck | null;
};

/** The last hour's counts; null: the emulator recorded none. */
export type TTopicCounts = { published: number | null; delivered: number | null; failed: number | null };

export type TTag = { key: string; value: string };

export type TTopicDetails = TTopic & {
  contentBasedDeduplication: boolean;
  policy: string | null;
  tags: TTag[];
  subscriptions: TSubscription[];
  counts: TTopicCounts;
};

export type TPublished = { messageId: string; sequenceNumber: string | null };
