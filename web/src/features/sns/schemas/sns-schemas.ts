import { z } from "zod";

const topicArn = z.string().regex(/^arn:aws[\w-]*:sns:[a-z0-9-]+:\d{12}:[\w-]{1,256}(\.fifo)?$/, "Not a topic ARN");
const subscriptionArn = z.string().regex(/^arn:aws[\w-]*:sns:[a-z0-9-]+:\d{12}:[\w.-]+:[\w-]+$/, "Not a subscription ARN");
const queueArn = z.string().regex(/^arn:aws[\w-]*:sqs:[a-z0-9-]+:\d{12}:[\w.-]{1,80}$/, "Not a queue ARN");

export const topicQuerySchema = z.object({ arn: topicArn });
export const subscriptionQuerySchema = z.object({ arn: subscriptionArn });

const attributeName = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,256}$/, "Letters, digits, _ - . only, at most 256")
  .refine((n) => !/^(aws\.|amazon\.)/i.test(n), "Names that start with AWS. or Amazon. are reserved")
  .refine((n) => !n.startsWith(".") && !n.endsWith(".") && !n.includes(".."), "No dot at the start or end, and no two in a row");

export const messageAttributeSchema = z
  .object({ name: attributeName, type: z.enum(["String", "Number"]), value: z.string().min(1, "Enter a value") })
  .refine((a) => a.type !== "Number" || /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(a.value.trim()), { message: "Enter a number", path: ["value"] });

/** A FIFO message group or deduplication ID; empty means none. */
const fifoId = z.union([z.literal(""), z.string().regex(/^[\w!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~-]{1,128}$/, "1 to 128 letters, digits or punctuation")]);

/** 256 KB in all, as SNS counts it: the message, the subject and the attributes. */
const MAX_BYTES = 256 * 1024;
const bytes = (s: string) => new TextEncoder().encode(s).length;

export const publishSchema = z
  .object({
    topicArn,
    message: z.string().min(1, "Enter a message"),
    subject: z
      .string()
      .max(100, "At most 100 characters")
      .refine((s) => !/[\r\n]/.test(s), "One line only")
      .optional(),
    attributes: z.array(messageAttributeSchema).max(10, "At most 10 attributes").default([]),
    /** Empty: none. */
    groupId: fifoId.optional(),
    deduplicationId: fifoId.optional(),
  })
  .refine((b) => new Set(b.attributes.map((a) => a.name)).size === b.attributes.length, { message: "Each attribute needs its own name", path: ["attributes"] })
  .refine((b) => bytes(b.message) + bytes(b.subject ?? "") + b.attributes.reduce((n, a) => n + bytes(a.name) + bytes(a.type) + bytes(a.value), 0) <= MAX_BYTES, {
    message: "A message, with its subject and attributes, can be at most 256 KB",
    path: ["message"],
  });
export type TPublishBody = z.output<typeof publishSchema>;

const isJsonObject = (text: string) => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
};

/** Only what is sent changes. An empty filter policy removes it; a dead-letter queue can't be removed (the emulator refuses). */
export const subscriptionUpdateSchema = z
  .object({
    arn: subscriptionArn,
    raw: z.boolean().optional(),
    filterPolicy: z
      .string()
      .refine((t) => t === "" || isJsonObject(t), "Enter a JSON object, or nothing to remove the filter")
      .optional(),
    filterPolicyScope: z.enum(["MessageAttributes", "MessageBody"]).optional(),
    deadLetterQueueArn: queueArn.optional(),
  })
  .refine((b) => b.raw !== undefined || b.filterPolicy !== undefined || b.filterPolicyScope !== undefined || b.deadLetterQueueArn !== undefined, { message: "Nothing to change" });
export type TSubscriptionUpdate = z.output<typeof subscriptionUpdateSchema>;
