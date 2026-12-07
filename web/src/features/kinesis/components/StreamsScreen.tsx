"use client";

import { useState } from "react";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useStreams } from "../hooks/use-kinesis";
import { retentionText } from "../lib/kinesis";
import type { TStream } from "../types";
import { KinesisNotice, ROOT, StatusText, StreamLink } from "./parts";

export function StreamsScreen() {
  const query = useStreams();
  const [filter, setFilter] = useState("");
  const all = query.data?.streams ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((s) => !needle || s.name.toLowerCase().includes(needle));
  return (
    <ListPage
      root={ROOT}
      title="Data streams"
      count={query.data ? rows.length : undefined}
      description="Ordered logs of records that each consumer reads at its own pace. Created by your infrastructure code, a design, or the AWS CLI."
      notice={<KinesisNotice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find streams by name" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TStream>
          rows={rows}
          keyOf={(s) => s.arn || s.name}
          empty={all.length ? "No stream matches." : "No streams. Create one with Terraform, a design, or the AWS CLI."}
          columns={[
            { header: "Name", cell: (s) => <StreamLink name={s.name} /> },
            { header: "Status", cell: (s) => <StatusText status={s.status} /> },
            { header: "Capacity mode", cell: (s) => (s.mode === "on-demand" ? "On-demand" : "Provisioned") },
            { header: "Open shards", numeric: true, cell: (s) => <span className="num">{s.openShards}</span> },
            { header: "Retention", cell: (s) => retentionText(s.retentionHours) },
            { header: "Encryption", cell: (s) => (s.kmsKeyId ? "KMS key" : <span className="text-counter">None</span>) },
          ]}
        />
      </div>
    </ListPage>
  );
}
