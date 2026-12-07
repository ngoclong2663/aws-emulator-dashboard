import { z } from "zod";

const streamName = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/, "Not a stream name");
const shardId = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/, "Not a shard ID");
const sequenceNumber = z.string().regex(/^(0|[1-9]\d{0,128})$/, "A sequence number is digits only");
/** 2^128 - 1, the largest hash key. */
const MAX_HASH = BigInt("340282366920938463463374607431768211455");

export const streamQuerySchema = z.object({ name: streamName });

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** A record, with its partition key, is at most 1 MiB. */
export const putSchema = z
  .object({
    stream: streamName,
    partitionKey: z.string().min(1, "Enter a partition key").max(256, "At most 256 characters"),
    data: z.string(),
    explicitHashKey: z.union([z.literal(""), z.string().regex(/^(0|[1-9]\d{0,38})$/, "A whole number").refine((h) => /^\d+$/.test(h) && BigInt(h) <= MAX_HASH, "At most 2^128 - 1")]).optional(),
  })
  .refine((b) => bytes(b.data) + bytes(b.partitionKey) <= 1024 * 1024, { message: "A record and its partition key can be at most 1 MiB", path: ["data"] });
export type TPutBody = z.output<typeof putSchema>;

export const readSchema = z
  .object({
    stream: streamName,
    shard: shardId,
    position: z.enum(["TRIM_HORIZON", "LATEST", "AT_SEQUENCE_NUMBER", "AFTER_SEQUENCE_NUMBER", "AT_TIMESTAMP"]),
    sequenceNumber: z.union([z.literal(""), sequenceNumber]).optional(),
    /** ISO 8601. */
    timestamp: z.union([z.literal(""), z.iso.datetime({ offset: true, message: "A date and time, such as 2026-12-07T10:00:00Z" })]).optional(),
    limit: z.number().int().min(1, "At least 1").max(100, "At most 100").default(25),
    /** The `nextIterator` of an earlier read: go on from there, as a consumer does. Kinesis keeps it 5 minutes. */
    iterator: z.string().min(1).max(4096).optional(),
  })
  .refine((b) => Boolean(b.iterator) || !b.position.endsWith("SEQUENCE_NUMBER") || Boolean(b.sequenceNumber), { message: "Enter a sequence number", path: ["sequenceNumber"] })
  .refine((b) => Boolean(b.iterator) || b.position !== "AT_TIMESTAMP" || Boolean(b.timestamp), { message: "Enter a date and time", path: ["timestamp"] });
export type TReadBody = z.output<typeof readSchema>;

/** Only what is sent changes. */
export const streamUpdateSchema = z
  .object({
    name: streamName,
    shards: z.number().int().min(1, "At least 1").max(500, "At most 500").optional(),
    retentionHours: z.number().int().min(24, "At least 24 hours").max(8760, "At most 8,760 hours (365 days)").optional(),
  })
  .refine((b) => b.shards !== undefined || b.retentionHours !== undefined, { message: "Nothing to change" });
export type TStreamUpdate = z.output<typeof streamUpdateSchema>;
