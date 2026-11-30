"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { useEmulatorHealth } from "@/features/emulator/hooks/use-emulator-health";
import { useTopology } from "@/features/vpc/hooks/use-vpc";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { deleteListenerApi } from "../api/elb-api";
import { useElbMutation, useLoadBalancer } from "../hooks/use-elb";
import { answeringListener, balancerStatus, stateText } from "../lib/status";
import type { TListener, TLoadBalancerDetails } from "../types";
import { ListenerDialog } from "./ListenerDialog";
import { LoadBalancerActions } from "./LoadBalancerActions";
import { ListenerPanel } from "./ListenerPanel";
import { DetailPage, linkClass, PairsPanel } from "./parts";

/** The address is inside the emulator's container, so a link in the browser couldn't work. */
function RequestPanel({ lb }: { lb: TLoadBalancerDetails }) {
  const health = useEmulatorHealth();
  const port = health.data ? new URL(health.data.endpoint).port : "9297";
  const answering = answeringListener(lb, lb.listeners);
  return (
    <ConsoleContainer
      title="Send a request"
      description={
        answering && lb.listeners.length > 1
          ? `The load balancer has one port in the emulator, and the listener with the lowest port number answers there: ${answering.protocol}:${answering.port}.`
          : "The load balancer's address is inside the emulator's container, so run this in a terminal."
      }
    >
      <CopyText label="command" value={`docker exec aws-emulator-${port} curl -si http://${lb.dnsName}/`} />
    </ConsoleContainer>
  );
}

function NetworkPanel({ lb }: { lb: TLoadBalancerDetails }) {
  const topology = useTopology(lb.vpcId, lb.vpcId !== "");
  const subnet = (id: string) => topology.data?.subnets.find((s) => s.id === id);
  const group = (id: string) => topology.data?.securityGroups.find((g) => g.id === id);
  return (
    <ConsoleContainer title="Network">
      <div className="flex flex-col gap-4">
        <KeyValueGrid
          items={[
            {
              label: "VPC",
              value: (
                <Link href={`/vpc/${lb.vpcId}`} className={linkClass}>
                  {topology.data?.vpc.name ?? lb.vpcId}
                </Link>
              ),
            },
            { label: "Security groups", value: lb.securityGroupIds.map((id) => (group(id) ? `${group(id)?.name} (${id})` : id)).join(", ") || "None" },
          ]}
        />
        <SimpleTable
          rows={lb.zones}
          keyOf={(z) => z.subnetId}
          empty="No subnets."
          columns={[
            { header: "Availability Zone", cell: (z) => z.name },
            { header: "Subnet", cell: (z) => subnet(z.subnetId)?.name ?? z.subnetId },
            { header: "Range", cell: (z) => <span className="num">{subnet(z.subnetId)?.cidr ?? "-"}</span> },
            { header: "Kind", cell: (z) => subnet(z.subnetId)?.kind ?? "-" },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}

function ListenersSection({ lb }: { lb: TLoadBalancerDetails }) {
  const [editing, setEditing] = useState<TListener | "new" | null>(null);
  const [deleting, setDeleting] = useState<TListener | null>(null);
  const del = useElbMutation(deleteListenerApi);
  const answering = answeringListener(lb, lb.listeners);
  // Gateway load balancers have one listener of their own kind, which isn't managed here.
  const canAdd = lb.type === "application" || lb.type === "network";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">
          Listeners <span className="font-normal text-counter">({lb.listeners.length})</span>
        </h2>
        {canAdd ? <ConsoleButton onClick={() => setEditing("new")}>Add listener</ConsoleButton> : null}
      </div>
      {lb.listeners.length === 0 ? (
        <ConsoleContainer>
          <p className="py-6 text-center text-muted-foreground">No listeners: nothing answers on this load balancer.</p>
        </ConsoleContainer>
      ) : null}
      {lb.listeners.map((l) => (
        <ListenerPanel key={l.arn} lb={lb} listener={l} answers={answering ? l.arn === answering.arn : null} onEdit={() => setEditing(l)} onDelete={() => setDeleting(l)} />
      ))}
      {editing ? <ListenerDialog lb={lb} listener={editing === "new" ? undefined : editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDeleteDialog
        key={deleting?.arn}
        open={deleting !== null}
        title="Delete listener"
        description={
          <>
            Deletes listener {deleting?.protocol}:{deleting?.port} and its rules. There is no undo.
          </>
        }
        confirmText={String(deleting?.port ?? "")}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.arn);
            toast.success(`Deleted listener ${deleting.protocol}:${deleting.port}`);
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err, "The listener could not be deleted"));
          }
        }}
      />
    </>
  );
}

export function LoadBalancerScreen({ arn }: { arn: string }) {
  const query = useLoadBalancer(arn);
  const lb = query.data;
  const answering = lb ? answeringListener(lb, lb.listeners) : null;
  return (
    <DetailPage section="Load balancers" sectionHref="/ec2/load-balancers" noun="load balancer" missingCode="LOAD_BALANCER_NOT_FOUND" arn={arn} query={query} actions={lb ? <LoadBalancerActions lb={lb} /> : undefined}>
      {lb ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: stateText(lb.type) },
                { label: "Scheme", value: stateText(lb.scheme) },
                { label: "State", value: <StatusIndicator type={balancerStatus(lb.state)}>{stateText(lb.state)}</StatusIndicator> },
                { label: "Address", value: <CopyText value={lb.dnsName} label="address" /> },
                { label: "Deletion protection", value: lb.deletionProtection ? "On" : "Off" },
                { label: "Created", value: formatDateTime(lb.createdAt) ?? "-" },
                { label: "ARN", value: <CopyText value={lb.arn} label="load balancer ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ListenersSection lb={lb} />
          {lb.type === "application" && answering ? <RequestPanel lb={lb} /> : null}
          <NetworkPanel lb={lb} />
          <PairsPanel title="Attributes" pairs={lb.attributes} empty="No attributes." />
          <PairsPanel title="Tags" pairs={lb.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
