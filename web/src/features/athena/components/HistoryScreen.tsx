"use client";

import { useState } from "react";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";

import { useQueries, useWorkgroups } from "../hooks/use-athena";
import { bytesText } from "../lib/athena";
import type { TQuerySummary } from "../types";
import { AthenaNotice, mono, QueryLink, QueryState, ROOT, secondsText, sqlLine, stamp } from "./parts";

export function HistoryScreen() {
  const workgroups = useWorkgroups();
  const [chosen, setWorkgroup] = useState("");
  const groups = workgroups.data?.workgroups ?? [];
  const workgroup = chosen || groups.find((g) => g.outputLocation)?.name || "primary";
  const query = useQueries(workgroup);
  const rows = query.data?.queries ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Recent queries"
      count={query.data ? rows.length : undefined}
      description="The newest 50 queries of a workgroup, with what each scanned. Open one to see why it failed or what it would cost."
      notice={<AthenaNotice />}
      query={query}
      actions={
        groups.length ? <ConsoleSelect label="Workgroup" className="w-48" value={workgroup} onChange={setWorkgroup} options={groups.map((g) => ({ value: g.name, label: g.name }))} /> : null
      }
    >
      <SimpleTable<TQuerySummary>
        rows={rows}
        keyOf={(q) => q.id}
        empty={`No queries in ${workgroup} yet. Run one in the editor.`}
        columns={[
          { header: "Query", cell: (q) => <QueryLink id={q.id} /> },
          { header: "SQL", cell: (q) => mono(sqlLine(q.sql)) },
          { header: "Status", cell: (q) => <QueryState state={q.state} /> },
          { header: "Run time", numeric: true, cell: (q) => secondsText(q.durationMs) },
          { header: "Data scanned", numeric: true, cell: (q) => bytesText(q.bytes) },
          { header: "Submitted", cell: (q) => stamp(q.submitted) },
        ]}
      />
    </ListPage>
  );
}
