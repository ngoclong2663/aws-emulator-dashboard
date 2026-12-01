"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { SimpleTable } from "@/components/console/SimpleTable";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { useTopology } from "@/features/vpc/hooks/use-vpc";
import { formatDateTime } from "@/lib/format";

import { databaseHref, databaseStatus, statusText } from "../lib/status";
import type { TEvent } from "../types";

export const ROOT = { label: "Aurora and RDS", href: "/rds/databases" };
export const linkClass = "font-bold text-link hover:text-link-hover hover:underline";

export const RdsNotice = () => (
  <ConsoleAlert>
    AWS Emulator creates databases that answer simple SQL, but not real migrations: use a PostgreSQL or MySQL container for your app. Databases aren&apos;t attached to their network.
  </ConsoleAlert>
);

export const DatabaseLink = ({ id, cluster, onClick }: { id: string; cluster: boolean; onClick?: () => void }) => (
  <Link href={databaseHref(id, cluster)} className={linkClass} onClick={onClick}>
    {id}
  </Link>
);

export const DatabaseStatus = ({ status }: { status: string }) => <StatusIndicator type={databaseStatus(status)}>{statusText(status)}</StatusIndicator>;

export function EventsPanel({ events }: { events: TEvent[] }) {
  return (
    <ConsoleContainer title="Events" counter={`(${events.length})`} description="Of the last day.">
      <SimpleTable
        rows={events.map((e, i) => ({ ...e, key: String(i) }))}
        keyOf={(e) => e.key}
        empty="No events."
        columns={[
          { header: "Time", cell: (e) => <span className="num">{formatDateTime(e.at) ?? "-"}</span> },
          { header: "Event", cell: (e) => e.message },
        ]}
      />
    </ConsoleContainer>
  );
}

type NetworkPanelProps = { vpcId: string | null; subnetGroup: string | null; subnetIds: string[]; securityGroupIds: string[]; zone?: string | null; description?: string };

/** Without a subnet group or security group the emulator can name ones that don't exist (measured), so nothing is linked unless it is there. */
export function NetworkPanel({ vpcId, subnetGroup, subnetIds, securityGroupIds, zone, description }: NetworkPanelProps) {
  const topology = useTopology(vpcId ?? "", vpcId !== null);
  const t = topology.data;
  const groupText = (id: string) => {
    const group = t?.securityGroups.find((g) => g.id === id);
    return group ? `${group.name} (${id})` : id;
  };
  return (
    <ConsoleContainer title="Network" description={description ?? "The emulator keeps these settings, but attaches nothing to the network."}>
      <div className="flex flex-col gap-4">
        <KeyValueGrid
          items={[
            {
              label: "VPC",
              value: t ? (
                <Link href={`/vpc/${t.vpc.id}`} className={linkClass}>
                  {t.vpc.name ?? t.vpc.id}
                </Link>
              ) : topology.isError ? (
                `${vpcId} (doesn't exist)`
              ) : (
                (vpcId ?? "-")
              ),
            },
            { label: "Subnet group", value: subnetGroup ?? "-" },
            ...(zone === undefined ? [] : [{ label: "Availability Zone", value: zone ?? "-" }]),
            { label: "Security groups", value: securityGroupIds.map(groupText).join(", ") || "None" },
          ]}
        />
        {subnetIds.length ? (
          <SimpleTable
            rows={subnetIds}
            keyOf={(id) => id}
            empty=""
            columns={[
              { header: "Subnet", cell: (id) => t?.subnets.find((s) => s.id === id)?.name ?? id },
              { header: "Availability Zone", cell: (id) => t?.subnets.find((s) => s.id === id)?.availabilityZone ?? "-" },
              { header: "Range", cell: (id) => <span className="num">{t?.subnets.find((s) => s.id === id)?.cidr ?? "-"}</span> },
              { header: "Kind", cell: (id) => t?.subnets.find((s) => s.id === id)?.kind ?? "-" },
            ]}
          />
        ) : null}
      </div>
    </ConsoleContainer>
  );
}
