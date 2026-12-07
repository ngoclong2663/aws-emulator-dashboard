"use client";

import { useState } from "react";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useLogGroups } from "../hooks/use-cloudwatch";
import { retentionText } from "../lib/cloudwatch";
import type { TLogGroup } from "../types";
import { CloudWatchNotice, LogGroupLink, none, ROOT, stamp } from "./parts";

export function LogGroupsScreen() {
  const query = useLogGroups();
  const [filter, setFilter] = useState("");
  const all = query.data?.groups ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((g) => !needle || g.name.toLowerCase().includes(needle));
  return (
    <ListPage
      root={ROOT}
      title="Log groups"
      count={query.data ? rows.length : undefined}
      description="Lambda writes to /aws/lambda/<function>; your code writes to its own groups. Retention decides how long lines are kept."
      notice={<CloudWatchNotice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find log groups by name" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TLogGroup>
          rows={rows}
          keyOf={(g) => g.name}
          empty={all.length ? "No log group matches." : "No log groups."}
          columns={[
            { header: "Name", cell: (g) => <LogGroupLink name={g.name} /> },
            { header: "Retention", cell: (g) => retentionText(g.retentionDays) },
            { header: "Metric filters", numeric: true, cell: (g) => g.metricFilters },
            { header: "Encryption", cell: (g) => (g.kmsKeyId ? "KMS key" : none) },
            { header: "Created", cell: (g) => stamp(g.createdAt) },
          ]}
        />
      </div>
    </ListPage>
  );
}
