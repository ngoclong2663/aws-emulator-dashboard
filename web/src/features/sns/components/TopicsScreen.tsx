"use client";

import { useState } from "react";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useTopics } from "../hooks/use-sns";
import type { TTopic } from "../types";
import { ROOT, SnsNotice, TopicLink } from "./parts";

export function TopicsScreen() {
  const query = useTopics();
  const [filter, setFilter] = useState("");
  const all = query.data?.topics ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((t) => !needle || [t.name, t.displayName, t.arn].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Topics"
      count={query.data ? rows.length : undefined}
      description="Publish once, and every subscription gets a copy. Created by your infrastructure code, a design, or the AWS CLI."
      notice={<SnsNotice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find topics by name" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TTopic>
          rows={rows}
          keyOf={(t) => t.arn}
          empty={all.length ? "No topic matches." : "No topics. Create one with Terraform, a design, or the AWS CLI."}
          columns={[
            { header: "Name", cell: (t) => <TopicLink arn={t.arn} /> },
            { header: "Type", cell: (t) => (t.fifo ? "FIFO" : "Standard") },
            { header: "Display name", cell: (t) => t.displayName || <span className="text-counter">-</span> },
            { header: "Subscriptions", numeric: true, cell: (t) => <span className="num">{t.pending ? `${t.confirmed} confirmed, ${t.pending} pending` : t.confirmed}</span> },
            { header: "Encryption", cell: (t) => (t.kmsKeyId ? <span className="break-all">{t.kmsKeyId}</span> : <span className="text-counter">None</span>) },
          ]}
        />
      </div>
    </ListPage>
  );
}
