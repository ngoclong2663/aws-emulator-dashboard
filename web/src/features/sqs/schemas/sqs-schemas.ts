import { z } from "zod";

/** 1 MiB: the emulator's (and AWS's) message size limit, measured. */
export const MAX_MESSAGE_BYTES = 1024 * 1024;

const byteLength = (text: string) => new TextEncoder().encode(text).length;

export const queueNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a queue name")
  .max(80, "At most 80 characters")
  .regex(/^[A-Za-z0-9_-]+(\.fifo)?$/, "Use letters, digits, hyphens and underscores (FIFO names end in .fifo)");

const intRange = (min: number, max: number, label: string) =>
  z.coerce.number({ error: `${label} must be a number` }).int(`${label} must be a whole number`).min(min, `${label}: ${min}–${max}`).max(max, `${label}: ${min}–${max}`);

export const createQueueSchema = z
  .object({
    name: queueNameSchema,
    fifo: z.boolean().default(false),
    visibilityTimeout: intRange(0, 43200, "Visibility timeout").default(30),
    retentionSeconds: intRange(60, 1209600, "Retention").default(345600),
    delaySeconds: intRange(0, 900, "Delay").default(0),
    contentBasedDeduplication: z.boolean().default(false),
    deadLetterQueue: z.string().trim().max(80).default(""),
    maxReceiveCount: intRange(1, 1000, "Maximum receives").default(3),
  })
  .refine((v) => v.fifo === v.name.endsWith(".fifo"), { message: "A FIFO queue name ends in .fifo, and only FIFO names do", path: ["name"] });
export type TCreateQueueValues = z.input<typeof createQueueSchema>;
export type TCreateQueueBody = z.output<typeof createQueueSchema>;

export const messageAttributeSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(256),
  type: z.enum(["String", "Number"]),
  value: z.string().min(1, "Enter a value"),
});

export const sendMessageSchema = z.object({
  body: z
    .string()
    .min(1, "Enter a message body")
    .refine((b) => byteLength(b) <= MAX_MESSAGE_BYTES, "A message can be at most 1 MiB"),
  attributes: z.array(messageAttributeSchema).max(10, "At most 10 attributes").default([]),
  delaySeconds: z.coerce.number().int().min(0).max(900).default(0),
  groupId: z.string().trim().max(128).default(""),
  deduplicationId: z.string().trim().max(128).default(""),
});
export type TSendMessageValues = z.input<typeof sendMessageSchema>;
export type TSendMessageBody = z.output<typeof sendMessageSchema>;

export const receiveSchema = z.object({
  max: z.coerce.number().int().min(1).max(10).default(10),
  /** Omit to use the queue's own visibility timeout. */
  visibilityTimeout: z.coerce.number().int().min(0).max(43200).optional(),
  waitSeconds: z.coerce.number().int().min(0).max(20).default(0),
});
export type TReceiveBody = z.output<typeof receiveSchema>;

export const deleteMessagesSchema = z.object({
  receiptHandles: z.array(z.string().min(1)).min(1, "Select at least one message").max(100),
});
