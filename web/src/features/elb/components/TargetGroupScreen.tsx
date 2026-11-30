"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { errorMessage } from "@/lib/form-errors";

import { deleteTargetGroupApi, deregisterTargetsApi } from "../api/elb-api";
import { useElbDelete, useElbMutation, useTargetGroup } from "../hooks/use-elb";
import { targetStatus } from "../lib/status";
import { elbKeys } from "../query-keys";
import type { TTarget, TTargetGroupDetails, TUse } from "../types";
import { BalancerLink, DetailPage, linkClass, PairsPanel } from "./parts";
import { HealthCheckDialog, RegisterTargetsDialog } from "./TargetGroupDialogs";

function HealthCheckPanel({ group, onEdit }: { group: TTargetGroupDetails; onEdit?: () => void }) {
  const h = group.healthCheck;
  return (
    <ConsoleContainer title="Health check" description="The emulator keeps these settings, but its checks never reach a target." actions={onEdit ? <ConsoleButton onClick={onEdit}>Edit</ConsoleButton> : undefined}>
      {h.enabled ? (
        <KeyValueGrid
          items={[
            { label: "Protocol and port", value: `${h.protocol}, ${h.port === "traffic-port" ? "the target's own port" : h.port}` },
            { label: "Path", value: h.path ?? "-" },
            { label: "Success codes", value: h.matcher ?? "-" },
            { label: "Every", value: `${h.interval} s, with a ${h.timeout} s timeout` },
            { label: "Healthy after", value: `${h.healthyThreshold} successes` },
            { label: "Unhealthy after", value: `${h.unhealthyThreshold} failures` },
          ]}
        />
      ) : (
        <p>Off</p>
      )}
    </ConsoleContainer>
  );
}

export function TargetGroupScreen({ arn }: { arn: string }) {
  const query = useTargetGroup(arn);
  const g = query.data;
  const router = useRouter();
  const [dialog, setDialog] = useState<"health" | "register" | "delete" | null>(null);
  const del = useElbDelete(deleteTargetGroupApi, elbKeys.targetGroup);
  const deregister = useElbMutation((t: TTarget) => deregisterTargetsApi(arn, { targets: [{ id: t.id, port: t.port }] }));
  // Lambda functions and ALBs as targets are shown, but not managed here.
  const managed = g?.targetType === "instance" || g?.targetType === "ip";
  const inUse = (g?.usedBy.length ?? 0) > 0;
  return (
    <DetailPage section="Target groups" sectionHref="/ec2/target-groups" noun="target group" missingCode="TARGET_GROUP_NOT_FOUND" arn={arn} query={query} actions={g ? <ConsoleButton disabled={inUse} title={inUse ? "A rule still forwards to it" : undefined} onClick={() => setDialog("delete")}>Delete</ConsoleButton> : undefined}>
      {g ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Protocol and port", value: g.protocol ? `${g.protocol}:${g.port ?? ""}` : "-" },
                { label: "Targets are", value: g.targetType === "ip" ? "IP addresses" : g.targetType === "instance" ? "Instances" : g.targetType },
                {
                  label: "VPC",
                  value: g.vpcId ? (
                    <Link href={`/vpc/${g.vpcId}`} className={linkClass}>
                      {g.vpcId}
                    </Link>
                  ) : (
                    "-"
                  ),
                },
                { label: "ARN", value: <CopyText value={g.arn} label="target group ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Targets" counter={`(${g.targets.length})`} actions={managed ? <ConsoleButton onClick={() => setDialog("register")}>Register targets</ConsoleButton> : undefined}>
            <SimpleTable<TTarget>
              rows={g.targets}
              keyOf={(t) => `${t.id}:${t.port}`}
              empty="No targets: a load balancer answers 503 here."
              columns={[
                {
                  header: "Target",
                  cell: (t) =>
                    g.targetType === "instance" ? (
                      <Link href={`/ec2/instances/${t.id}`} className={linkClass}>
                        {t.id}
                      </Link>
                    ) : (
                      <span className="font-mono text-[13px]">{t.id}</span>
                    ),
                },
                { header: "Port", numeric: true, cell: (t) => t.port ?? "-" },
                { header: "Zone", cell: (t) => t.availabilityZone ?? "-" },
                { header: "Health", cell: (t) => <StatusIndicator type={targetStatus(t).type}>{targetStatus(t).text}</StatusIndicator> },
                { header: "Reason", cell: (t) => t.description ?? t.reason ?? "-" },
                {
                  header: "Actions",
                  cell: (t) =>
                    managed && t.state !== "draining" ? (
                      <span className="flex justify-end">
                        <RowAction
                          label={`Deregister ${t.id} port ${t.port}`}
                          disabled={deregister.isPending}
                          onClick={async () => {
                            try {
                              await deregister.mutateAsync(t);
                              toast.success(`Deregistered ${t.id}`);
                            } catch (err) {
                              toast.error(errorMessage(err, "The target could not be deregistered"));
                            }
                          }}
                        >
                          Deregister
                        </RowAction>
                      </span>
                    ) : null,
                },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Used by" counter={`(${g.usedBy.length})`}>
            <SimpleTable<TUse>
              rows={g.usedBy}
              keyOf={(u) => `${u.listenerArn} ${u.priority}`}
              empty="No rule forwards here."
              columns={[
                { header: "Load balancer", cell: (u) => <BalancerLink arn={u.loadBalancerArn} /> },
                { header: "Listener", cell: (u) => `${u.protocol}:${u.port}` },
                { header: "Rule", cell: (u) => (u.priority === null ? "Default rule" : `Priority ${u.priority}`) },
                { header: "Weight", numeric: true, cell: (u) => u.weight },
              ]}
            />
          </ConsoleContainer>
          <HealthCheckPanel group={g} onEdit={managed && g.healthCheck.enabled ? () => setDialog("health") : undefined} />
          <PairsPanel title="Attributes" pairs={g.attributes} empty="No attributes." />
          <PairsPanel title="Tags" pairs={g.tags} empty="No tags." />
        </>
      ) : null}
      {g && dialog === "health" ? <HealthCheckDialog group={g} onClose={() => setDialog(null)} /> : null}
      {g && dialog === "register" ? <RegisterTargetsDialog group={g} onClose={() => setDialog(null)} /> : null}
      <ConfirmDeleteDialog
        open={dialog === "delete"}
        title="Delete target group"
        description={<>Deletes {g?.name}. Its targets keep running. There is no undo.</>}
        confirmText={g?.name ?? ""}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDialog(null)}
        onConfirm={async () => {
          try {
            await del.mutateAsync(arn);
            toast.success(`Deleted target group ${g?.name}`);
            setDialog(null);
            router.push("/ec2/target-groups");
          } catch (err) {
            toast.error(errorMessage(err, "The target group could not be deleted"));
          }
        }}
      />
    </DetailPage>
  );
}
