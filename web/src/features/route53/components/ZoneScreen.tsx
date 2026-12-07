"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { useChangeRecords, useZone } from "../hooks/use-route53";
import { EMULATOR_APPLIES, isEditable, POLICY_LABELS, routingText, toInput } from "../lib/route53";
import type { TRecord, TZoneDetails } from "../types";
import { HealthCheckLink, linkClass, ROOT, Route53Notice } from "./parts";
import { RecordDialog } from "./RecordDialog";
import { TestRecordPanel } from "./TestRecordPanel";

const keyOf = (r: TRecord) => `${r.name} ${r.type} ${r.setId ?? ""}`;

function Target({ r }: { r: TRecord }) {
  if (!r.alias) {
    return (
      <ul className="font-mono text-[13px] leading-5 break-all">
        {r.values.map((v) => (
          <li key={v}>{v}</li>
        ))}
      </ul>
    );
  }
  return (
    <span className="flex flex-col break-all">
      <span className="text-xs text-counter">Alias{r.alias.evaluateHealth ? ", evaluates health" : ""}</span>
      {r.target ? (
        <Link href={r.target.href} className={linkClass}>
          {r.target.kind === "distribution" ? "CloudFront " : r.target.kind === "load-balancer" ? "Load balancer " : ""}
          {r.target.label}
        </Link>
      ) : (
        <span className="font-mono text-[13px]">{r.alias.dnsName}</span>
      )}
    </span>
  );
}

function RecordsPanel({ zone }: { zone: TZoneDetails }) {
  const change = useChangeRecords(zone.id);
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<TRecord | "new" | null>(null);
  const [removing, setRemoving] = useState<TRecord | null>(null);
  const needle = filter.trim().toLowerCase();
  const rows = zone.records.filter((r) => !needle || [r.name, r.type, r.setId ?? "", ...r.values, r.alias?.dnsName ?? ""].some((x) => x.toLowerCase().includes(needle)));
  const notApplied = [...new Set(zone.records.filter((r) => !EMULATOR_APPLIES[r.policy]).map((r) => POLICY_LABELS[r.policy].toLowerCase()))].sort();
  const notAppliedText = notApplied.length > 1 ? `${notApplied.slice(0, -1).join(", ")} and ${notApplied.at(-1)}` : notApplied[0];
  return (
    <ConsoleContainer
      title={`Records (${zone.records.length})`}
      description="Each name and type answers by its routing policy. Records with the same name and type are told apart by their record ID."
      actions={
        <ConsoleButton variant="primary" onClick={() => setEditing("new")}>
          Create record
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-3">
        {notApplied.length ? (
          <ConsoleAlert type="info">
            Records here use {notAppliedText} routing, which the emulator&apos;s DNS doesn&apos;t apply. Test a record below to see what AWS would answer.
          </ConsoleAlert>
        ) : null}
        <TextFilter value={filter} onChange={setFilter} placeholder="Find records by name, type or value" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TRecord>
          rows={rows}
          keyOf={keyOf}
          empty={zone.records.length ? "No record matches." : "No records."}
          columns={[
            { header: "Record name", cell: (r) => <span className="font-bold break-all">{r.name}</span> },
            { header: "Type", cell: (r) => r.type },
            { header: "Routing", cell: (r) => (r.setId ? <span className="flex flex-col">{routingText(r)}<span className="text-xs text-counter">{r.setId}</span></span> : routingText(r)) },
            { header: "Value or route traffic to", cell: (r) => <Target r={r} /> },
            { header: "TTL", numeric: true, cell: (r) => (r.ttl === null ? <span className="text-counter">-</span> : r.ttl.toLocaleString("en-US")) },
            { header: "Health check", cell: (r) => (r.healthCheckId ? <HealthCheckLink id={r.healthCheckId} name={r.healthCheckId.slice(0, 8)} /> : <span className="text-counter">-</span>) },
            {
              header: "Actions",
              cell: (r) =>
                isEditable(r, zone.name) ? (
                  <span className="flex gap-3">
                    <RowAction label={`Edit ${r.name} ${r.type}${r.setId ? ` ${r.setId}` : ""}`} onClick={() => setEditing(r)}>
                      Edit
                    </RowAction>
                    <RowAction label={`Delete ${r.name} ${r.type}${r.setId ? ` ${r.setId}` : ""}`} onClick={() => setRemoving(r)}>
                      Delete
                    </RowAction>
                  </span>
                ) : null,
            },
          ]}
        />
      </div>
      {editing ? <RecordDialog zone={zone} record={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDeleteDialog
        open={removing !== null}
        title="Delete record"
        description={removing ? `${removing.name} ${removing.type}${removing.setId ? ` (${removing.setId})` : ""} stops answering at once. Resolvers may keep the old answer for its TTL.` : ""}
        confirmText={removing?.name ?? ""}
        action="Delete"
        pendingText="Deleting…"
        pending={change.isPending}
        onConfirm={() =>
          removing &&
          change.mutate({ zoneId: zone.id, remove: toInput(removing) }, { onSuccess: () => setRemoving(null), onError: (err) => toast.error(errorMessage(err, "Route 53 refused the change")) })
        }
        onOpenChange={(open) => !open && setRemoving(null)}
      />
    </ConsoleContainer>
  );
}

export function ZoneScreen({ id }: { id: string }) {
  const query = useZone(id);
  const z = query.data;
  return (
    <DetailPage root={ROOT} section="Hosted zones" sectionHref="/route53" name={z?.name ?? "Hosted zone"} noun="hosted zone" missingCode="ZONE_NOT_FOUND" notice={<Route53Notice />} query={query}>
      {z ? (
        <>
          <ConsoleContainer title="Hosted zone details">
            <KeyValueGrid
              items={[
                { label: "Type", value: z.private ? "Private: answers only inside its VPCs" : "Public: answers anyone on the internet" },
                { label: "Records", value: <span className="num">{z.recordCount.toLocaleString("en-US")}</span> },
                z.private
                  ? { label: "VPCs", value: z.vpcs.length ? z.vpcs.map((v) => `${v.id} (${v.region})`).join(", ") : "None" }
                  : { label: "Name servers", value: <ul className="font-mono text-[13px]">{z.nameServers.map((n) => <li key={n}>{n}</li>)}</ul> },
                { label: "Comment", value: z.comment || "-" },
                { label: "Hosted zone ID", value: <CopyText value={z.id} label="hosted zone ID" /> },
              ]}
            />
          </ConsoleContainer>
          <TestRecordPanel zoneId={z.id} zoneName={z.name} />
          <RecordsPanel zone={z} />
          <PairsPanel title="Tags" pairs={z.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
