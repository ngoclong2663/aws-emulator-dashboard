"use client";

import Link from "next/link";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { formatCount, formatDateTime } from "@/lib/format";

import { useBuses } from "../hooks/use-events";
import { sendHref } from "../lib/targets";
import type { TBus } from "../types";
import { EventsNotice, linkClass, ROOT } from "./parts";

export function BusesScreen() {
  const query = useBuses();
  const rows = query.data?.buses ?? [];
  return (
    <ListPage root={ROOT} title="Event buses" count={query.data ? rows.length : undefined} description="Events are sent to a bus. Its rules decide where they go." notice={<EventsNotice />} query={query}>
      <SimpleTable<TBus>
        rows={rows}
        keyOf={(b) => b.name}
        empty="No event buses."
        columns={[
          {
            header: "Name",
            cell: (b) => (
              <Link href={`/eventbridge/rules?bus=${encodeURIComponent(b.name)}`} className={linkClass}>
                {b.name}
              </Link>
            ),
          },
          { header: "Rules", numeric: true, cell: (b) => formatCount(b.ruleCount) },
          { header: "Description", cell: (b) => b.description ?? "-" },
          { header: "Policy", cell: (b) => (b.hasPolicy ? "Yes" : "None") },
          { header: "Created", cell: (b) => <span className="num">{formatDateTime(b.createdAt) ?? "-"}</span> },
          {
            header: "Actions",
            cell: (b) => (
              <Link href={sendHref(b.name)} className={linkClass} aria-label={`Send event to ${b.name}`}>
                Send event
              </Link>
            ),
          },
        ]}
      />
    </ListPage>
  );
}
