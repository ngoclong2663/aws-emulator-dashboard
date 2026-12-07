import "server-only";

import {
  DecreaseStreamRetentionPeriodCommand,
  DescribeStreamSummaryCommand,
  GetRecordsCommand,
  GetShardIteratorCommand,
  IncreaseStreamRetentionPeriodCommand,
  ListShardsCommand,
  ListStreamConsumersCommand,
  ListStreamsCommand,
  ListTagsForStreamCommand,
  PutRecordCommand,
  type _Record,
  type StreamDescriptionSummary,
  type Tag,
  UpdateShardCountCommand,
} from "@aws-sdk/client-kinesis";
import { ListEventSourceMappingsCommand } from "@aws-sdk/client-lambda";

import type { TPutBody, TReadBody, TStreamUpdate } from "@/features/kinesis/schemas/kinesis-schemas";
import type { TConsumer, TPutResult, TReadResult, TRecord, TShard, TStream, TStreamDetails, TStreamMapping, TTag } from "@/features/kinesis/types";
import { getClients } from "@/server/emulator/clients";
import { order, pages } from "@/server/events/shared";
import { ApiError } from "@/server/http/api-error";

/** GetRecords may answer empty while records wait further on: it is asked again, at most this many times. */
const MAX_CALLS = 5;

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();
const iso = (d: Date | undefined) => (d ? d.toISOString() : null);

/** Kinesis calls a missing stream and a missing shard ResourceNotFoundException, which the shared mapping takes for a table. */
async function kinesis<T>(invalid: "INVALID_RECORD" | "INVALID_POSITION" | "AWS_VALIDATION_ERROR", work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err);
    if (code === "ResourceNotFoundException") {
      if (message.startsWith("Could not find shard")) throw new ApiError(404, "SHARD_NOT_FOUND", "The shard does not exist in this stream");
      throw new ApiError(404, "STREAM_NOT_FOUND", "The stream does not exist");
    }
    if (code === "KMSDisabledException") throw new ApiError(400, "KEY_DISABLED", `The stream's key is disabled: ${message}`);
    if (code === "KMSInvalidStateException") throw new ApiError(400, "KEY_PENDING_DELETION", `The stream's key can't be used: ${message}`);
    if (code.startsWith("KMS")) throw new ApiError(400, "KEY_DISABLED", `The stream's key can't be used: ${message}`);
    if (code === "ExpiredIteratorException") throw new ApiError(400, "INVALID_POSITION", "Kinesis keeps a read position for 5 minutes, and this one expired: read again");
    if (code === "InvalidArgumentException" || code === "ValidationException") throw new ApiError(400, invalid, message || "Kinesis refused the request");
    if (code === "ResourceInUseException" || code === "LimitExceededException") throw new ApiError(409, "STREAM_BUSY", message || "The stream is busy");
    throw err;
  }
}

function streamOf(s: StreamDescriptionSummary | undefined, name: string): TStream {
  return {
    name: s?.StreamName ?? name,
    arn: s?.StreamARN ?? "",
    status: s?.StreamStatus ?? "",
    mode: s?.StreamModeDetails?.StreamMode === "ON_DEMAND" ? "on-demand" : "provisioned",
    openShards: s?.OpenShardCount ?? 0,
    retentionHours: s?.RetentionPeriodHours ?? 24,
    kmsKeyId: s?.EncryptionType === "KMS" ? (s.KeyId ?? null) : null,
    consumers: s?.ConsumerCount ?? 0,
    createdAt: iso(s?.StreamCreationTimestamp),
  };
}

const summaryOf = async (name: string) => {
  const { kinesis: client } = await getClients();
  return (await client.send(new DescribeStreamSummaryCommand({ StreamName: name }))).StreamDescriptionSummary;
};

export async function listStreams(): Promise<{ streams: TStream[] }> {
  const { kinesis: client } = await getClients();
  const names = await pages(async (NextToken) => {
    const out = await client.send(new ListStreamsCommand({ NextToken }));
    return { items: out.StreamSummaries?.map((s) => s.StreamName ?? "") ?? out.StreamNames, next: out.HasMoreStreams ? out.NextToken : undefined };
  });
  // A stream deleted between the two calls is left out.
  const streams = await Promise.all(names.filter(Boolean).map((n) => summaryOf(n).then((s) => streamOf(s, n), (err: unknown) => (codeOf(err) === "ResourceNotFoundException" ? null : Promise.reject(err)))));
  return { streams: streams.filter((s) => s !== null).sort((x, y) => order(x.name, y.name)) };
}

const tagsOf = (tags: Tag[]) => tags.map((t): TTag => ({ key: t.Key ?? "", value: t.Value ?? "" })).sort((x, y) => order(x.key, y.key));

export function getStream(name: string): Promise<TStreamDetails> {
  return kinesis("AWS_VALIDATION_ERROR", async () => {
    const { kinesis: client, lambda } = await getClients();
    const s = await summaryOf(name);
    const arn = s?.StreamARN ?? "";
    const [shards, consumers, mappings, tags] = await Promise.all([
      pages(async (NextToken) => {
        const out = await client.send(new ListShardsCommand(NextToken ? { NextToken } : { StreamName: name }));
        return { items: out.Shards, next: out.NextToken };
      }),
      pages(async (NextToken) => {
        const out = await client.send(new ListStreamConsumersCommand({ StreamARN: arn, NextToken }));
        return { items: out.Consumers, next: out.NextToken };
      }),
      pages(async (Marker) => {
        const out = await lambda.send(new ListEventSourceMappingsCommand({ EventSourceArn: arn, Marker }));
        return { items: out.EventSourceMappings, next: out.NextMarker };
      }),
      // 50 tags a call, then from the last key.
      (async () => {
        const all: Tag[] = [];
        let start: string | undefined;
        for (;;) {
          const out = await client.send(new ListTagsForStreamCommand({ StreamName: name, ExclusiveStartTagKey: start }));
          all.push(...(out.Tags ?? []));
          if (!out.HasMoreTags || !out.Tags?.length) return all;
          start = out.Tags.at(-1)?.Key;
        }
      })(),
    ]);
    return {
      ...streamOf(s, name),
      maxRecordKiB: s?.MaxRecordSizeInKiB ?? 1024,
      shards: shards
        .map(
          (x): TShard => ({
            id: x.ShardId ?? "",
            parent: x.ParentShardId ?? null,
            adjacentParent: x.AdjacentParentShardId ?? null,
            open: !x.SequenceNumberRange?.EndingSequenceNumber,
            startingHashKey: x.HashKeyRange?.StartingHashKey ?? "",
            endingHashKey: x.HashKeyRange?.EndingHashKey ?? "",
            startingSequenceNumber: x.SequenceNumberRange?.StartingSequenceNumber ?? "",
            endingSequenceNumber: x.SequenceNumberRange?.EndingSequenceNumber ?? null,
          }),
        )
        .sort((a, b) => order(a.id, b.id)),
      consumerList: consumers.map((c): TConsumer => ({ name: c.ConsumerName ?? "", arn: c.ConsumerARN ?? "", status: c.ConsumerStatus ?? "", createdAt: iso(c.ConsumerCreationTimestamp) })).sort((a, b) => order(a.name, b.name)),
      mappings: mappings
        .map((m): TStreamMapping => ({ uuid: m.UUID ?? "", functionName: (m.FunctionArn ?? "").split(":")[6] ?? m.FunctionArn ?? "", state: m.State ?? "", startingPosition: m.StartingPosition ?? null, batchSize: m.BatchSize ?? null }))
        .sort((a, b) => order(a.functionName, b.functionName) || order(a.uuid, b.uuid)),
      tags: tagsOf(tags),
    };
  });
}

export function putRecord(body: TPutBody): Promise<TPutResult> {
  return kinesis("INVALID_RECORD", async () => {
    const { kinesis: client } = await getClients();
    const out = await client.send(new PutRecordCommand({ StreamName: body.stream, PartitionKey: body.partitionKey, Data: new TextEncoder().encode(body.data), ExplicitHashKey: body.explicitHashKey || undefined }));
    return { shardId: out.ShardId ?? "", sequenceNumber: out.SequenceNumber ?? "" };
  });
}

const decoder = new TextDecoder("utf-8", { fatal: true });

function recordOf(r: _Record): TRecord {
  const data = r.Data ?? new Uint8Array();
  let text: string | null;
  try {
    text = decoder.decode(data);
  } catch {
    text = null;
  }
  return { sequenceNumber: r.SequenceNumber ?? "", partitionKey: r.PartitionKey ?? "", arrivedAt: iso(r.ApproximateArrivalTimestamp), text, base64: Buffer.from(data).toString("base64"), bytes: data.length };
}

/**
 * From a position (or an earlier read's iterator), until `limit` records, the newest record, or the end of a closed
 * shard. Going on from the iterator matters after LATEST: asking for LATEST again would skip what arrived meanwhile.
 */
export function readRecords(body: TReadBody): Promise<TReadResult> {
  return kinesis("INVALID_POSITION", async () => {
    const { kinesis: client } = await getClients();
    let iterator =
      body.iterator ??
      (
        await client.send(
          new GetShardIteratorCommand({
            StreamName: body.stream,
            ShardId: body.shard,
            ShardIteratorType: body.position,
            StartingSequenceNumber: body.position.endsWith("SEQUENCE_NUMBER") ? body.sequenceNumber : undefined,
            Timestamp: body.position === "AT_TIMESTAMP" && body.timestamp ? new Date(body.timestamp) : undefined,
          }),
        )
      ).ShardIterator;
    const records: TRecord[] = [];
    let caughtUp = false;
    let childShards: string[] = [];
    for (let call = 0; call < MAX_CALLS && iterator && records.length < body.limit; call++) {
      const out = await client.send(new GetRecordsCommand({ ShardIterator: iterator, Limit: body.limit - records.length }));
      records.push(...(out.Records ?? []).map(recordOf));
      caughtUp = out.MillisBehindLatest === 0;
      childShards = (out.ChildShards ?? []).map((c) => c.ShardId ?? "").filter(Boolean);
      iterator = out.NextShardIterator;
      if (caughtUp && !(out.Records ?? []).length) break;
    }
    const ended = !iterator;
    return { records, caughtUp: caughtUp || ended, ended, childShards: ended ? childShards.sort(order) : [], nextIterator: iterator ?? null };
  });
}

/**
 * Retention first, then shards (provisioned streams only), each only when it changes: resharding leaves the stream
 * UPDATING for a few seconds, and Kinesis refuses a retention change until then (measured).
 */
export function updateStream(body: TStreamUpdate): Promise<{ name: string }> {
  return kinesis("AWS_VALIDATION_ERROR", async () => {
    const { kinesis: client } = await getClients();
    const s = streamOf(await summaryOf(body.name), body.name);
    if (body.retentionHours !== undefined && body.retentionHours !== s.retentionHours) {
      const Command = body.retentionHours > s.retentionHours ? IncreaseStreamRetentionPeriodCommand : DecreaseStreamRetentionPeriodCommand;
      await client.send(new Command({ StreamName: body.name, RetentionPeriodHours: body.retentionHours }));
    }
    if (body.shards !== undefined && body.shards !== s.openShards) {
      if (s.mode === "on-demand") throw new ApiError(400, "AWS_VALIDATION_ERROR", "An on-demand stream manages its shards: only a provisioned stream's shard count can be set", { fields: { shards: ["On-demand streams manage their shards"] } });
      await client.send(new UpdateShardCountCommand({ StreamName: body.name, TargetShardCount: body.shards, ScalingType: "UNIFORM_SCALING" }));
    }
    return { name: body.name };
  });
}
