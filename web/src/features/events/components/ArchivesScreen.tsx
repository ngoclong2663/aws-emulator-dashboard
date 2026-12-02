"use client";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { formatBytesText, formatCount, formatDateTime, pluralize } from "@/lib/format";

import { useArchives } from "../hooks/use-events";
import type { TArchive } from "../types";
import { EventsNotice, ROOT, StateText } from "./parts";

export function ArchivesScreen() {
  const query = useArchives();
  const rows = query.data?.archives ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Archives"
      count={query.data ? rows.length : undefined}
      description="Events a bus keeps, to be replayed. Each makes a rule of its own on the bus."
      notice={<EventsNotice />}
      query={query}
    >
      <SimpleTable<TArchive>
        rows={rows}
        keyOf={(a) => a.name}
        empty="No archives."
        columns={[
          { header: "Name", cell: (a) => <span className="font-bold">{a.name}</span> },
          { header: "State", cell: (a) => <StateText state={a.state} /> },
          { header: "Event bus", cell: (a) => a.bus },
          { header: "Events", numeric: true, cell: (a) => formatCount(a.eventCount) },
          { header: "Size", numeric: true, cell: (a) => formatBytesText(a.sizeBytes) },
          { header: "Kept", cell: (a) => (a.retentionDays ? pluralize(a.retentionDays, "day") : "Without end") },
          { header: "Pattern", cell: (a) => (a.pattern ? <span className="font-mono text-[13px] break-all">{a.pattern}</span> : "Every event") },
          { header: "Created", cell: (a) => <span className="num">{formatDateTime(a.createdAt) ?? "-"}</span> },
        ]}
      />
    </ListPage>
  );
}
