"use client";

import { useState } from "react";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useZones } from "../hooks/use-route53";
import type { TZone } from "../types";
import { ROOT, Route53Notice, ZoneLink } from "./parts";

export function ZonesScreen() {
  const query = useZones();
  const [filter, setFilter] = useState("");
  const all = query.data?.zones ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((z) => !needle || [z.name, z.id, z.comment].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Hosted zones"
      count={query.data ? rows.length : undefined}
      description="A zone holds the records of one domain: public for the internet, private for chosen VPCs. Created by your infrastructure code, a design, or the AWS CLI."
      notice={<Route53Notice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find zones by name or ID" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TZone>
          rows={rows}
          keyOf={(z) => z.id}
          empty={all.length ? "No zone matches." : "No hosted zones. Create one with Terraform, a design, or the AWS CLI."}
          columns={[
            { header: "Domain name", cell: (z) => <ZoneLink id={z.id} name={z.name} /> },
            { header: "Type", cell: (z) => (z.private ? "Private" : "Public") },
            { header: "Records", numeric: true, cell: (z) => z.recordCount.toLocaleString("en-US") },
            { header: "Comment", cell: (z) => z.comment || <span className="text-counter">-</span> },
            { header: "Hosted zone ID", cell: (z) => <span className="font-mono text-[13px]">{z.id}</span> },
          ]}
        />
      </div>
    </ListPage>
  );
}
