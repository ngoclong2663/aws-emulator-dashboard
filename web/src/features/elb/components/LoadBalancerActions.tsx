"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { errorMessage } from "@/lib/form-errors";

import { deleteLoadBalancerApi, setProtectionApi } from "../api/elb-api";
import { useElbDelete, useElbMutation } from "../hooks/use-elb";
import { nameOfArn } from "../lib/arn";
import { elbKeys } from "../query-keys";
import type { TLoadBalancerDetails } from "../types";

const groupsOf = (lb: TLoadBalancerDetails) => [...new Set(lb.listeners.flatMap((l) => l.rules.flatMap((r) => r.actions.flatMap((a) => a.targetGroups.map((g) => nameOfArn(g.arn))))))].sort();

export function LoadBalancerActions({ lb }: { lb: TLoadBalancerDetails }) {
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const protect = useElbMutation((enabled: boolean) => setProtectionApi(lb.arn, enabled));
  const del = useElbDelete(deleteLoadBalancerApi, elbKeys.loadBalancer);
  const groups = groupsOf(lb);
  return (
    <>
      <ConsoleButton
        disabled={protect.isPending}
        onClick={async () => {
          try {
            await protect.mutateAsync(!lb.deletionProtection);
            toast.success(lb.deletionProtection ? "Turned off deletion protection" : "Turned on deletion protection");
          } catch (err) {
            toast.error(errorMessage(err, "Deletion protection could not be changed"));
          }
        }}
      >
        {lb.deletionProtection ? "Turn off protection" : "Turn on protection"}
      </ConsoleButton>
      <ConsoleButton disabled={lb.deletionProtection} onClick={() => setDeleting(true)}>
        Delete load balancer
      </ConsoleButton>
      <ConfirmDeleteDialog
        open={deleting}
        title="Delete load balancer"
        description={
          <>
            Deletes {lb.name} with its listeners and rules. There is no undo.
            {groups.length ? ` Its target groups stay: ${groups.join(", ")}.` : ""}
          </>
        }
        confirmText={lb.name}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(lb.arn);
            toast.success(`Deleted load balancer ${lb.name}`);
            setDeleting(false);
            router.push("/ec2/load-balancers");
          } catch (err) {
            toast.error(errorMessage(err, "The load balancer could not be deleted"));
          }
        }}
      />
    </>
  );
}
