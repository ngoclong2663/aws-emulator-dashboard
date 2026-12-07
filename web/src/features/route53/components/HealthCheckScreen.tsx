"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteHealthCheck, useHealthCheck } from "../hooks/use-route53";
import type { THealthCheckUser, TObservation } from "../types";
import { HealthCheckLink, HealthStatus, ROOT, Route53Notice, ZoneLink } from "./parts";

const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-US", { hour12: false }) : "-");

export function HealthCheckScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useHealthCheck(id);
  const remove = useDeleteHealthCheck();
  const [removing, setRemoving] = useState(false);
  const h = query.data;
  const calculated = h?.type === "CALCULATED";
  return (
    <DetailPage
      root={ROOT}
      section="Health checks"
      sectionHref="/route53/health-checks"
      name={h ? h.name || h.id : "Health check"}
      noun="health check"
      missingCode="HEALTH_CHECK_NOT_FOUND"
      notice={<Route53Notice />}
      query={query}
      actions={h ? <ConsoleButton onClick={() => setRemoving(true)}>Delete</ConsoleButton> : null}
    >
      {h ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Status", value: <HealthStatus status={h.status} /> },
                { label: "Monitors", value: <span className="break-all">{h.target}</span> },
                ...(calculated
                  ? [{ label: "Children", value: <ul className="flex flex-col">{h.children.map((c) => <li key={c}><HealthCheckLink id={c} /></li>)}</ul> }]
                  : [
                      { label: "Checkers succeeding", value: `${h.healthyCheckers} of ${h.checkers}` },
                      { label: "Request interval", value: h.interval ? `${h.interval} seconds` : "-" },
                      { label: "Failure threshold", value: h.failureThreshold ?? "-" },
                    ]),
                { label: "Inverted", value: h.inverted ? "Yes: healthy when the endpoint fails" : "No" },
                { label: "HealthCheckStatus metric", value: h.metric === null ? "No data in the last hour" : h.metric >= 1 ? "1 (healthy)" : "0 (unhealthy)" },
                { label: "Health check ID", value: <CopyText value={h.id} label="health check ID" /> },
              ]}
            />
          </ConsoleContainer>
          {h.disabled ? <ConsoleAlert type="info">This check is disabled: Route 53 treats it as healthy whatever the endpoint answers.</ConsoleAlert> : null}
          {!calculated ? (
            <ConsoleContainer title="Health checkers" description="Each checker's last report. Route 53 counts the check healthy while more than 18% of them succeed.">
              <SimpleTable<TObservation>
                rows={h.observations}
                keyOf={(o) => `${o.region} ${o.ip}`}
                empty="No reports yet: the first arrive within a minute."
                columns={[
                  { header: "Region", cell: (o) => o.region },
                  { header: "Checker IP", cell: (o) => <span className="font-mono text-[13px]">{o.ip}</span> },
                  { header: "Last report", cell: (o) => <StatusIndicator type={o.status.startsWith("Success") ? "success" : "error"}>{o.status}</StatusIndicator> },
                  { header: "Checked at", cell: (o) => <span className="num">{timeOf(o.checkedAt)}</span> },
                ]}
              />
            </ConsoleContainer>
          ) : null}
          <ConsoleContainer title="Records that use this check">
            <SimpleTable<THealthCheckUser>
              rows={h.usedBy}
              keyOf={(u) => `${u.zoneId} ${u.name} ${u.type} ${u.setId ?? ""}`}
              empty="No record uses this check: it changes no answer."
              columns={[
                { header: "Hosted zone", cell: (u) => <ZoneLink id={u.zoneId} name={u.zoneName} /> },
                { header: "Record name", cell: (u) => <span className="break-all">{u.name}</span> },
                { header: "Type", cell: (u) => u.type },
                { header: "Record ID", cell: (u) => u.setId ?? <span className="text-counter">-</span> },
              ]}
            />
          </ConsoleContainer>
          <PairsPanel title="Tags" pairs={h.tags} empty="No tags." />
          <ConfirmDeleteDialog
            open={removing}
            title="Delete health check"
            description={h.usedBy.length ? "Records still use this check. AWS refuses to delete it until they no longer name it; the emulator deletes it anyway, and the records keep a check that no longer exists." : "Its checkers stop asking the endpoint."}
            confirmText={h.name || h.id}
            pending={remove.isPending}
            onConfirm={() =>
              remove.mutate(h.id, {
                onSuccess: () => router.push("/route53/health-checks"),
                onError: (err) => toast.error(errorMessage(err, "Route 53 refused to delete the health check")),
              })
            }
            onOpenChange={setRemoving}
          />
        </>
      ) : null}
    </DetailPage>
  );
}
