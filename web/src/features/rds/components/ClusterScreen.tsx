"use client";

import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { secretHref } from "@/features/secrets/components/CreateSecretDialog";
import { formatDateTime, pluralize } from "@/lib/format";

import { useCluster } from "../hooks/use-rds";
import { DatabaseLink, DatabaseStatus, EventsPanel, linkClass, NetworkPanel, RdsNotice, ROOT } from "./parts";

const onOff = (on: boolean) => (on ? "On" : "Off");

export function ClusterScreen({ id }: { id: string }) {
  const query = useCluster(id);
  const c = query.data;
  return (
    <DetailPage root={ROOT} section="Databases" sectionHref="/rds/databases" name={id} noun="database" missingCode="DATABASE_NOT_FOUND" notice={<RdsNotice />} query={query}>
      {c ? (
        <>
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "Status", value: <DatabaseStatus status={c.status} /> },
                { label: "Engine", value: `${c.engine} ${c.engineVersion}` },
                { label: "Created", value: formatDateTime(c.createdAt) ?? "-" },
                { label: "Database name", value: c.databaseName ?? "-" },
                { label: "Master user", value: c.username || "-" },
                {
                  label: "Master password",
                  value: c.secretArn ? (
                    <Link href={secretHref(c.secretArn)} className={linkClass}>
                      In Secrets Manager
                    </Link>
                  ) : (
                    "Set by whoever created it"
                  ),
                },
                { label: "Data API", value: onOff(c.httpEndpoint) },
                { label: "Encryption", value: onOff(c.encrypted) },
                { label: "Deletion protection", value: onOff(c.deletionProtection) },
                { label: "Backups", value: c.backupDays ? `Kept ${pluralize(c.backupDays, "day")}` : "Off" },
                { label: "Parameter group", value: c.parameterGroup ?? "-" },
                { label: "ARN", value: <CopyText value={c.arn} label="cluster ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer title="Instances" counter={`(${c.members.length})`}>
            <SimpleTable
              rows={c.members}
              keyOf={(m) => m.id}
              empty="No instances."
              columns={[
                { header: "Identifier", cell: (m) => <DatabaseLink id={m.id} cluster={false} /> },
                { header: "Role", cell: (m) => (m.writer ? "Writer" : "Reader") },
              ]}
            />
          </ConsoleContainer>
          <NetworkPanel vpcId={c.vpcId} subnetGroup={c.subnetGroup} subnetIds={c.subnetIds} securityGroupIds={c.securityGroupIds} />
          <EventsPanel events={c.events} />
          <PairsPanel title="Tags" pairs={c.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
