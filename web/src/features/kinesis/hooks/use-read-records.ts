import { useState } from "react";

import { errorMessage } from "@/lib/form-errors";

import { readRecordsApi } from "../api/kinesis-api";
import type { TPosition, TReadResult, TRecord } from "../types";

/** A read, then "more" goes on from the iterator the read returned, as a consumer would. */
export function useReadRecords(stream: string, firstShard: string) {
  const [shard, setShard] = useState(firstShard);
  const [position, setPosition] = useState<TPosition>("TRIM_HORIZON");
  const [sequenceNumber, setSequenceNumber] = useState("");
  const [timestamp, setTimestamp] = useState("");
  const [limit, setLimit] = useState(25);
  const [records, setRecords] = useState<TRecord[]>([]);
  const [last, setLast] = useState<TReadResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const run = async (from: { position: TPosition; sequenceNumber?: string; timestamp?: string; iterator?: string }, append: boolean) => {
    setPending(true);
    setError(null);
    try {
      const result = await readRecordsApi({ stream, shard, limit, ...from });
      setRecords((all) => (append ? [...all, ...result.records] : result.records));
      setLast(result);
    } catch (err) {
      setError(errorMessage(err, "The records could not be read"));
      if (!append) setLast(null);
    } finally {
      setPending(false);
    }
  };

  const read = () => {
    const at = timestamp ? new Date(timestamp) : null;
    return run({ position, sequenceNumber: position.endsWith("SEQUENCE_NUMBER") ? sequenceNumber.trim() : undefined, timestamp: position === "AT_TIMESTAMP" && at && !Number.isNaN(at.getTime()) ? at.toISOString() : undefined }, false);
  };
  /** Goes on from where the last read stopped, even after an empty LATEST read. */
  const more = () => (last?.nextIterator ? run({ position, iterator: last.nextIterator }, true) : read());
  const chooseShard = (next: string) => {
    setShard(next);
    setRecords([]);
    setLast(null);
  };
  /** Start again from a record: replay from it. */
  const from = (sequence: string) => {
    setPosition("AT_SEQUENCE_NUMBER");
    setSequenceNumber(sequence);
  };

  return { shard, chooseShard, position, setPosition, sequenceNumber, setSequenceNumber, timestamp, setTimestamp, limit, setLimit, records, last, error, pending, read, more, from };
}
