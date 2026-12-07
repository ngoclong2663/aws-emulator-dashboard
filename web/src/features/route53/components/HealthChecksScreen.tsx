"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

import { useHealthChecks } from "../hooks/use-route53";
import { healthCheckHref } from "../lib/route53";
import type { THealthCheck } from "../types";
import { CreateHealthCheckDialog } from "./CreateHealthCheckDialog";
import { HealthCheckLink, HealthStatus, ROOT, Route53Notice } from "./parts";

export function HealthChecksScreen() {
  const router = useRouter();
  const query = useHealthChecks();
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(false);
  const all = query.data?.healthChecks ?? [];
  const needle = filter.trim().toLowerCase();
  const rows = all.filter((h) => !needle || [h.name, h.id, h.target, h.type].some((x) => x.toLowerCase().includes(needle)));
  return (
    <ListPage
      root={ROOT}
      title="Health checks"
      count={query.data ? rows.length : undefined}
      description="A record with a health check leaves the answers while it is unhealthy; failover and multivalue records depend on them."
      notice={<Route53Notice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create health check
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find health checks by name, ID or endpoint" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<THealthCheck>
          rows={rows}
          keyOf={(h) => h.id}
          empty={all.length ? "No health check matches." : "No health checks."}
          columns={[
            { header: "Name", cell: (h) => <HealthCheckLink id={h.id} name={h.name} /> },
            { header: "Status", cell: (h) => <HealthStatus status={h.status} /> },
            { header: "Monitors", cell: (h) => <span className="break-all">{h.target}</span> },
            { header: "Checkers", numeric: true, cell: (h) => (h.type === "CALCULATED" ? "-" : `${h.healthyCheckers} of ${h.checkers} succeed`) },
            { header: "Options", cell: (h) => [h.inverted ? "Inverted" : "", h.disabled ? "Disabled" : ""].filter(Boolean).join(", ") || <span className="text-counter">-</span> },
          ]}
        />
      </div>
      {creating ? <CreateHealthCheckDialog checks={all} onClose={() => setCreating(false)} onCreated={(id) => router.push(healthCheckHref(id))} /> : null}
    </ListPage>
  );
}
