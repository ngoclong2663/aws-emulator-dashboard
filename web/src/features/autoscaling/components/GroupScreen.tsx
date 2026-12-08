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
import { DetailPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { nameOfArn, targetGroupHref } from "@/features/elb/lib/arn";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteGroup, useGroup } from "../hooks/use-autoscaling";
import { GROUPS_HREF } from "../lib/autoscaling";
import type { TGroupDetails, TTag } from "../types";
import { CapacityDialog, ProcessesDialog, RefreshDialog } from "./ActionDialogs";
import { GroupDialog } from "./GroupDialog";
import { ActivityPanel, HooksPanel, InstancesPanel, PoliciesPanel, RefreshPanel, ScheduledPanel, WarmPoolPanel, WhyPanel } from "./Panels";
import { AutoScalingNotice, linkClass, none, ROOT, stamp } from "./parts";

function DetailsPanel({ g }: { g: TGroupDetails }) {
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          {
            label: "Launch template",
            value: g.template ? (
              <span className="break-all">
                <Link href={`/ec2/launch-templates/${g.template.id}`} className={linkClass}>
                  {g.template.name || g.template.id}
                </Link>{" "}
                <span className="text-counter">{g.template.version}</span>
              </span>
            ) : (
              none
            ),
          },
          { label: "VPC", value: g.vpcId ? <Link href={`/vpc/${g.vpcId}`} className={linkClass}>{g.vpcId}</Link> : none },
          { label: "Subnets", value: g.subnetIds.length ? <span className="font-mono text-[13px] break-all">{g.subnetIds.join(", ")}</span> : none },
          { label: "Zones", value: g.zones.join(", ") || none },
          { label: "Health check", value: `${g.healthCheckType === "ELB" ? "EC2 and load balancer" : "EC2"}, grace period ${g.healthCheckGrace} s` },
          { label: "Default cooldown", value: `${g.defaultCooldown} s` },
          {
            label: "Target groups",
            value: g.targetGroupArns.length ? (
              <span className="flex flex-col">
                {g.targetGroupArns.map((arn) => (
                  <Link key={arn} href={targetGroupHref(arn)} className={linkClass}>
                    {nameOfArn(arn)}
                  </Link>
                ))}
              </span>
            ) : (
              "None"
            ),
          },
          { label: "Suspended processes", value: g.suspended.join(", ") || "None" },
          { label: "Group metrics", value: g.metricsEnabled ? "Collected" : "Not collected" },
          { label: "Created", value: stamp(g.createdAt) },
          { label: "ARN", value: <CopyText value={g.arn} label="group ARN" /> },
        ]}
      />
    </ConsoleContainer>
  );
}

function TagsPanel({ tags }: { tags: TTag[] }) {
  return (
    <ConsoleContainer title="Tags" counter={`(${tags.length})`} description="Tags marked to propagate are copied to each instance at launch.">
      <SimpleTable<TTag>
        rows={tags}
        keyOf={(t) => t.key}
        empty="No tags."
        columns={[
          { header: "Key", cell: (t) => t.key },
          { header: "Value", cell: (t) => t.value || none },
          { header: "Copied to instances", cell: (t) => (t.propagate ? "Yes" : "No") },
        ]}
      />
    </ConsoleContainer>
  );
}

type TDialog = "edit" | "capacity" | "processes" | "refresh" | "delete" | null;

export function GroupScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useGroup(name);
  const remove = useDeleteGroup();
  const [dialog, setDialog] = useState<TDialog>(null);
  const g = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Auto Scaling groups"
      sectionHref={GROUPS_HREF}
      name={name || "Auto Scaling group"}
      noun="Auto Scaling group"
      missingCode="GROUP_NOT_FOUND"
      notice={<AutoScalingNotice />}
      query={query}
      actions={
        g ? (
          <>
            <ConsoleButton onClick={() => setDialog("delete")}>Delete</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("processes")}>Suspend or resume</ConsoleButton>
            <ConsoleButton onClick={() => setDialog("edit")}>Edit</ConsoleButton>
            <ConsoleButton variant="primary" onClick={() => setDialog("capacity")}>
              Set desired capacity
            </ConsoleButton>
          </>
        ) : null
      }
    >
      {g ? (
        <>
          <WhyPanel g={g} />
          <InstancesPanel g={g} />
          <PoliciesPanel g={g} />
          <ScheduledPanel g={g} />
          <HooksPanel g={g} />
          <RefreshPanel g={g} onStart={() => setDialog("refresh")} />
          <WarmPoolPanel g={g} />
          <ActivityPanel g={g} />
          <DetailsPanel g={g} />
          <TagsPanel tags={g.tags} />
          {dialog === "edit" ? <GroupDialog group={g} onClose={() => setDialog(null)} onSaved={() => undefined} /> : null}
          {dialog === "capacity" ? <CapacityDialog group={g} onClose={() => setDialog(null)} /> : null}
          {dialog === "processes" ? <ProcessesDialog group={g} onClose={() => setDialog(null)} /> : null}
          {dialog === "refresh" ? <RefreshDialog group={g} onClose={() => setDialog(null)} /> : null}
          <ConfirmDeleteDialog
            open={dialog === "delete"}
            title={`Delete Auto Scaling group ${g.name}?`}
            description={g.instances.length ? `Its ${g.instances.length} instance${g.instances.length === 1 ? " is" : "s are"} terminated, and its policies, scheduled actions and hooks go with it.` : "Its policies, scheduled actions and hooks go with it."}
            confirmText={g.name}
            pending={remove.isPending}
            onOpenChange={(open) => setDialog(open ? "delete" : null)}
            onConfirm={() =>
              remove.mutate(
                { name: g.name, force: true },
                {
                  onSuccess: () => {
                    toast.success(`Group ${g.name} deleted`);
                    router.push(GROUPS_HREF);
                  },
                  onError: (e) => toast.error(errorMessage(e, "Auto Scaling refused to delete the group")),
                },
              )
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
