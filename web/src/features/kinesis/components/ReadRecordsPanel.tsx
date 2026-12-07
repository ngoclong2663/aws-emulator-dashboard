"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { formatDateTime, pluralize } from "@/lib/format";

import { useReadRecords } from "../hooks/use-read-records";
import { POSITIONS } from "../lib/kinesis";
import type { TPosition, TRecord, TShard } from "../types";

export function ReadRecordsPanel({ stream, shards }: { stream: string; shards: TShard[] }) {
  const r = useReadRecords(stream, shards.find((s) => s.open)?.id ?? shards[0]?.id ?? "");
  const shardOptions = shards.map((s) => ({ value: s.id, label: `${s.id}${s.open ? "" : " (closed)"}` }));
  return (
    <ConsoleContainer title="Read records" description="Reading doesn't remove anything: each consumer keeps its own position, and records stay for the retention period.">
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          <Field>
            <FieldLabel>Shard</FieldLabel>
            <ConsoleSelect label="Shard" value={r.shard} onChange={r.chooseShard} options={shardOptions} />
          </Field>
          <Field>
            <FieldLabel>Start</FieldLabel>
            <ConsoleSelect<TPosition> label="Start" value={r.position} onChange={r.setPosition} options={POSITIONS.map((p) => ({ value: p.value, label: p.label }))} />
          </Field>
          {r.position.endsWith("SEQUENCE_NUMBER") ? (
            <Field>
              <FieldLabel htmlFor="read-sequence">Sequence number</FieldLabel>
              <Input id="read-sequence" autoComplete="off" spellCheck={false} inputMode="numeric" value={r.sequenceNumber} onChange={(e) => r.setSequenceNumber(e.target.value)} />
            </Field>
          ) : null}
          {r.position === "AT_TIMESTAMP" ? (
            <Field>
              <FieldLabel htmlFor="read-time">Time (your time zone)</FieldLabel>
              <Input id="read-time" type="datetime-local" step="1" value={r.timestamp} onChange={(e) => r.setTimestamp(e.target.value)} />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="read-limit">At most</FieldLabel>
            <Input id="read-limit" type="number" min={1} max={100} value={r.limit} onChange={(e) => r.setLimit(Math.min(100, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <ConsoleButton variant="primary" disabled={r.pending || !r.shard} onClick={r.read}>
            {r.pending ? "Reading…" : "Read"}
          </ConsoleButton>
          {r.last && !r.last.ended ? (
            <ConsoleButton disabled={r.pending} onClick={r.more}>
              Read more
            </ConsoleButton>
          ) : null}
        </div>
        {r.error ? (
          <ConsoleAlert type="error" title="Kinesis refused the read">
            {r.error}
          </ConsoleAlert>
        ) : null}
        {r.last ? (
          <div className="flex flex-col gap-3" aria-live="polite">
            <p>
              {pluralize(r.records.length, "record")} read.{" "}
              {r.last.ended ? (
                <StatusIndicator type="info">{`This shard is closed and read to its end. Its records go on in ${r.last.childShards.join(" and ") || "its child shards"}.`}</StatusIndicator>
              ) : r.last.caughtUp ? (
                <StatusIndicator type="success">Caught up: nothing newer on this shard yet.</StatusIndicator>
              ) : (
                <StatusIndicator type="info">More records wait: Read more.</StatusIndicator>
              )}
            </p>
            {r.records.length ? (
              <SimpleTable<TRecord>
                rows={r.records}
                keyOf={(x) => x.sequenceNumber}
                empty=""
                columns={[
                  { header: "Partition key", cell: (x) => <span className="break-all">{x.partitionKey}</span> },
                  { header: "Data", cell: (x) => (x.text !== null ? <span className="block min-w-40 font-mono text-[13px] break-all whitespace-pre-wrap">{x.text}</span> : <span className="block min-w-40 font-mono text-[13px] break-all text-counter">base64 {x.base64}</span>) },
                  { header: "Arrived", cell: (x) => <span className="num">{x.arrivedAt ? formatDateTime(x.arrivedAt) : "-"}</span> },
                  {
                    header: "Sequence number",
                    cell: (x) => (
                      <ConsoleButton variant="link" className="h-auto max-w-56 px-0 py-0 text-left font-mono text-[13px] break-all whitespace-normal" aria-label={`Read again from ${x.sequenceNumber}`} onClick={() => r.from(x.sequenceNumber)}>
                        {x.sequenceNumber}
                      </ConsoleButton>
                    ),
                  },
                ]}
              />
            ) : null}
            {r.records.length ? <p className="text-xs text-counter">Pick a sequence number to read again from that record.</p> : null}
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}
