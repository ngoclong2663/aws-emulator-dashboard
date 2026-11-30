"use client";

import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";

import { useTargetGroup } from "../hooks/use-elb";
import { targetStatus } from "../lib/status";
import type { TTarget, TTargetGroupDetails, TUse } from "../types";
import { BalancerLink, DetailPage, linkClass, PairsPanel } from "./parts";

function HealthCheckPanel({ group }: { group: TTargetGroupDetails }) {
  const h = group.healthCheck;
  return (
    <ConsoleContainer title="Health check" description="The emulator keeps these settings, but its checks never reach a target.">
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
  return (
    <DetailPage section="Target groups" sectionHref="/ec2/target-groups" noun="target group" missingCode="TARGET_GROUP_NOT_FOUND" arn={arn} query={query}>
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
          <ConsoleContainer title="Targets" counter={`(${g.targets.length})`}>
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
          <HealthCheckPanel group={g} />
          <PairsPanel title="Attributes" pairs={g.attributes} empty="No attributes." />
          <PairsPanel title="Tags" pairs={g.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
