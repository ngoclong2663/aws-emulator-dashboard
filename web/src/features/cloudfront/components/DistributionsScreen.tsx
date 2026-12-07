"use client";

import { useState } from "react";

import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useDistributions } from "../hooks/use-cloudfront";
import { statusType } from "../lib/cloudfront";
import type { TDistribution } from "../types";
import { CloudFrontNotice, DistributionLink, ROOT } from "./parts";

export function DistributionsScreen() {
  const query = useDistributions();
  const [filter, setFilter] = useState("");
  const all = query.data?.distributions ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((d) => !needle || [d.id, d.name, d.domain, d.comment, ...d.aliases].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Distributions"
      count={query.data ? rows.length : undefined}
      description="A distribution serves your origins from edge locations near viewers and keeps copies there. Created by your infrastructure code, a design, or the AWS CLI."
      notice={<CloudFrontNotice />}
      query={query}
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find distributions by ID, name or domain" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TDistribution>
          rows={rows}
          keyOf={(d) => d.id}
          empty={all.length ? "No distribution matches." : "No distributions. Create one with Terraform, a design, or the AWS CLI."}
          columns={[
            { header: "ID", cell: (d) => <DistributionLink id={d.id} name={d.name ? `${d.name} (${d.id})` : d.id} /> },
            { header: "Status", cell: (d) => <StatusIndicator type={statusType(d.status)}>{d.status}</StatusIndicator> },
            { header: "State", cell: (d) => (d.enabled ? <StatusIndicator type="success">Enabled</StatusIndicator> : <StatusIndicator type="stopped">Disabled</StatusIndicator>) },
            { header: "Domain name", cell: (d) => <span className="font-mono text-[13px] break-all">{d.domain}</span> },
            { header: "Origins", numeric: true, cell: (d) => d.origins },
            { header: "Alternate domain names", cell: (d) => (d.aliases.length ? d.aliases.join(", ") : <span className="text-counter">-</span>) },
            { header: "Description", cell: (d) => d.comment || <span className="text-counter">-</span> },
          ]}
        />
      </div>
    </ListPage>
  );
}
