"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { formatDateTime } from "@/lib/format";

import { useStream } from "../hooks/use-kinesis";
import { retentionText } from "../lib/kinesis";
import type { TConsumer, TShard, TStreamMapping } from "../types";
import { EditStreamDialog } from "./EditStreamDialog";
import { KinesisNotice, linkClass, ROOT, StatusText } from "./parts";
import { PutRecordPanel } from "./PutRecordPanel";
import { ReadRecordsPanel } from "./ReadRecordsPanel";

const parentsText = (s: TShard) => [s.parent, s.adjacentParent].filter(Boolean).join(" and ") || "-";

export function StreamScreen({ name }: { name: string }) {
  const query = useStream(name);
  const [editing, setEditing] = useState(false);
  const s = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Data streams"
      sectionHref="/kinesis"
      name={name || "Stream"}
      noun="stream"
      missingCode="STREAM_NOT_FOUND"
      notice={<KinesisNotice />}
      query={query}
      actions={s ? <ConsoleButton onClick={() => setEditing(true)}>Edit</ConsoleButton> : null}
    >
      {s ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Status", value: <StatusText status={s.status} /> },
                { label: "Capacity mode", value: s.mode === "on-demand" ? "On-demand: AWS adds shards as traffic grows" : "Provisioned: the shards you set" },
                { label: "Open shards", value: <span className="num">{s.openShards}</span> },
                { label: "Retention", value: retentionText(s.retentionHours) },
                {
                  label: "Encryption",
                  value: s.kmsKeyId ? (
                    <Link href={`/kms/key?id=${encodeURIComponent(s.kmsKeyId)}`} className={`${linkClass} break-all`}>
                      {s.kmsKeyId}
                    </Link>
                  ) : (
                    "None"
                  ),
                },
                { label: "Largest record", value: `${s.maxRecordKiB.toLocaleString("en-US")} KiB` },
                { label: "Created", value: <span className="num">{formatDateTime(s.createdAt) ?? "-"}</span> },
                { label: "ARN", value: <CopyText value={s.arn} label="stream ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <PutRecordPanel stream={s.name} />
            <ReadRecordsPanel key={s.shards.map((x) => x.id).join()} stream={s.name} shards={s.shards} />
          </div>
          <ConsoleContainer title="Shards" counter={`(${s.shards.length})`} description="Resharding closes shards and opens their children; a closed shard's records stay readable for the retention period.">
            <SimpleTable<TShard>
              rows={s.shards}
              keyOf={(x) => x.id}
              empty="No shards."
              columns={[
                { header: "Shard", cell: (x) => <span className="font-mono text-[13px]">{x.id}</span> },
                { header: "State", cell: (x) => <StatusIndicator type={x.open ? "success" : "stopped"}>{x.open ? "Open" : "Closed"}</StatusIndicator> },
                { header: "Parents", cell: (x) => <span className="font-mono text-[13px]">{parentsText(x)}</span> },
                { header: "Hash keys from", numeric: true, cell: (x) => <span className="num break-all">{x.startingHashKey}</span> },
                { header: "To", numeric: true, cell: (x) => <span className="num break-all">{x.endingHashKey}</span> },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Lambda triggers" counter={`(${s.mappings.length})`} description="Event source mappings that call a function with batches of records. In the emulator they deliver nothing.">
            <SimpleTable<TStreamMapping>
              rows={s.mappings}
              keyOf={(m) => m.uuid}
              empty="No function reads this stream."
              columns={[
                {
                  header: "Function",
                  cell: (m) => (
                    <Link href={`/lambda/functions/view?name=${encodeURIComponent(m.functionName)}`} className={linkClass}>
                      {m.functionName}
                    </Link>
                  ),
                },
                { header: "State", cell: (m) => m.state || "-" },
                { header: "Starts at", cell: (m) => m.startingPosition ?? "-" },
                { header: "Batch size", numeric: true, cell: (m) => <span className="num">{m.batchSize ?? "-"}</span> },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Enhanced fan-out consumers" counter={`(${s.consumerList.length})`} description="Each gets its own 2 MB/s per shard.">
            <SimpleTable<TConsumer>
              rows={s.consumerList}
              keyOf={(c) => c.arn}
              empty="No registered consumers."
              columns={[
                { header: "Name", cell: (c) => c.name },
                { header: "Status", cell: (c) => <StatusText status={c.status} /> },
                { header: "Registered", cell: (c) => <span className="num">{formatDateTime(c.createdAt) ?? "-"}</span> },
              ]}
            />
          </ConsoleContainer>
          <PairsPanel title="Tags" pairs={s.tags} empty="No tags." />
          {editing ? <EditStreamDialog stream={s} onClose={() => setEditing(false)} /> : null}
        </>
      ) : null}
    </DetailPage>
  );
}
