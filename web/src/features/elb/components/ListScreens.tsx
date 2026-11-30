"use client";

import Link from "next/link";

import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { formatDateTime } from "@/lib/format";

import { useLoadBalancers, useTargetGroups } from "../hooks/use-elb";
import { balancerStatus, stateText } from "../lib/status";
import type { TLoadBalancer, TTargetGroup } from "../types";
import { BalancerLink, GroupLink, linkClass, ListPage } from "./parts";

const vpcLink = (id: string | null) =>
  id ? (
    <Link href={`/vpc/${id}`} className={linkClass}>
      {id}
    </Link>
  ) : (
    "-"
  );

export function LoadBalancersScreen() {
  const query = useLoadBalancers();
  const rows = query.data?.loadBalancers ?? [];
  return (
    <ListPage title="Load balancers" count={query.data ? rows.length : undefined} description="Created by your infrastructure code or the AWS CLI." query={query}>
      <SimpleTable<TLoadBalancer>
        rows={rows}
        keyOf={(l) => l.arn}
        empty="No load balancers. Create one with Terraform or the AWS CLI."
        columns={[
          { header: "Name", cell: (l) => <BalancerLink arn={l.arn} /> },
          { header: "State", cell: (l) => <StatusIndicator type={balancerStatus(l.state)}>{stateText(l.state)}</StatusIndicator> },
          { header: "Type", cell: (l) => stateText(l.type) },
          { header: "Scheme", cell: (l) => stateText(l.scheme) },
          { header: "VPC", cell: (l) => vpcLink(l.vpcId) },
          { header: "Zones", cell: (l) => l.zones.map((z) => z.name).join(", ") },
          { header: "Created", cell: (l) => <span className="num">{formatDateTime(l.createdAt) ?? "-"}</span> },
        ]}
      />
    </ListPage>
  );
}

export function TargetGroupsTable({ groups, empty }: { groups: TTargetGroup[]; empty: string }) {
  return (
    <SimpleTable<TTargetGroup>
      rows={groups}
      keyOf={(g) => g.arn}
      empty={empty}
      columns={[
        { header: "Name", cell: (g) => <GroupLink arn={g.arn} /> },
        { header: "Protocol", cell: (g) => (g.protocol ? `${g.protocol}:${g.port ?? ""}` : "-") },
        { header: "Targets are", cell: (g) => (g.targetType === "ip" ? "IP addresses" : g.targetType === "instance" ? "Instances" : stateText(g.targetType)) },
        { header: "VPC", cell: (g) => vpcLink(g.vpcId) },
        {
          header: "Load balancer",
          cell: (g) =>
            g.loadBalancerArns.length ? (
              <span className="flex flex-wrap gap-x-3">
                {g.loadBalancerArns.map((arn) => (
                  <BalancerLink key={arn} arn={arn} />
                ))}
              </span>
            ) : (
              "Not used"
            ),
        },
      ]}
    />
  );
}

export function TargetGroupsScreen() {
  const query = useTargetGroups();
  const groups = query.data?.targetGroups ?? [];
  return (
    <ListPage title="Target groups" count={query.data ? groups.length : undefined} description="Where load balancers send requests." query={query}>
      <TargetGroupsTable groups={groups} empty="No target groups. Create one with Terraform or the AWS CLI." />
    </ListPage>
  );
}
