export type TStreamMode = "on-demand" | "provisioned";

export type TStream = {
  name: string;
  arn: string;
  /** CREATING, ACTIVE, UPDATING or DELETING. */
  status: string;
  mode: TStreamMode;
  openShards: number;
  retentionHours: number;
  /** The key, as the stream reports it (an ID or ARN), or null when not encrypted. */
  kmsKeyId: string | null;
  consumers: number;
  createdAt: string | null;
};

export type TShard = {
  id: string;
  parent: string | null;
  adjacentParent: string | null;
  /** A closed shard takes no more records; its records stay readable for the retention period. */
  open: boolean;
  startingHashKey: string;
  endingHashKey: string;
  startingSequenceNumber: string;
  endingSequenceNumber: string | null;
};

export type TConsumer = { name: string; arn: string; status: string; createdAt: string | null };

export type TStreamMapping = { uuid: string; functionName: string; state: string; startingPosition: string | null; batchSize: number | null };

export type TTag = { key: string; value: string };

export type TStreamDetails = TStream & { maxRecordKiB: number; shards: TShard[]; consumers: number; consumerList: TConsumer[]; mappings: TStreamMapping[]; tags: TTag[] };

export type TPutResult = { shardId: string; sequenceNumber: string };

export type TPosition = "TRIM_HORIZON" | "LATEST" | "AT_SEQUENCE_NUMBER" | "AFTER_SEQUENCE_NUMBER" | "AT_TIMESTAMP";

/** `text`: the data as UTF-8, or null when it isn't. */
export type TRecord = { sequenceNumber: string; partitionKey: string; arrivedAt: string | null; text: string | null; base64: string; bytes: number };

/**
 * `caughtUp`: the last read reached the newest record. `ended`: a closed shard read to its end; its records go on in
 * `childShards`.
 */
/** `nextIterator` goes on after this read (null once a closed shard is read to its end). */
export type TReadResult = { records: TRecord[]; caughtUp: boolean; ended: boolean; childShards: string[]; nextIterator: string | null };
