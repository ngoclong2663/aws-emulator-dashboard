"use client";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Skeleton } from "@/components/ui/skeleton";
import { TargetGroupsTable } from "@/features/elb/components/ListScreens";
import { BalancerLink } from "@/features/elb/components/parts";
import { useTargetGroups } from "@/features/elb/hooks/use-elb";
import { balancerStatus, stateText } from "@/features/elb/lib/status";

import type { TTopology } from "../types";

export function LoadBalancersTab({ topology }: { topology: TTopology }) {
  const groups = useTargetGroups({ vpc: topology.vpc.id });
  const subnetName = (id: string) => topology.subnets.find((s) => s.id === id)?.name ?? id;
  return (
    <div className="flex flex-col gap-5">
      <ConsoleContainer title="Load balancers" counter={`(${topology.loadBalancers.length})`}>
        <SimpleTable
          rows={topology.loadBalancers}
          keyOf={(l) => l.arn}
          empty="No load balancers."
          columns={[
            { header: "Name", cell: (l) => <BalancerLink arn={l.arn} /> },
            { header: "State", cell: (l) => <StatusIndicator type={balancerStatus(l.state)}>{stateText(l.state)}</StatusIndicator> },
            { header: "Type", cell: (l) => stateText(l.type) },
            { header: "Scheme", cell: (l) => stateText(l.scheme) },
            { header: "Subnets", cell: (l) => l.subnetIds.map(subnetName).join(", ") },
          ]}
        />
      </ConsoleContainer>
      <ConsoleContainer title="Target groups" counter={groups.data ? `(${groups.data.targetGroups.length})` : undefined}>
        {groups.isError ? (
          <p className="text-muted-foreground">Couldn&apos;t load the target groups: {groups.error.message}</p>
        ) : groups.data ? (
          <TargetGroupsTable groups={groups.data.targetGroups} empty="No target groups." />
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </ConsoleContainer>
    </div>
  );
}
