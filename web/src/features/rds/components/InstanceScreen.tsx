"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { RefreshButton } from "@/components/console/RefreshButton";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { Skeleton } from "@/components/ui/skeleton";
import { useEmulatorHealth } from "@/features/emulator/hooks/use-emulator-health";
import { secretHref } from "@/features/secrets/components/CreateSecretDialog";
import { formatBytesText, formatDateTime, pluralize } from "@/lib/format";

import { useInstance, useLog } from "../hooks/use-rds";
import { hasPsql, parameterGroupHref } from "../lib/status";
import type { TInstanceDetails, TLogFile } from "../types";
import { DatabaseLink, DatabaseStatus, EventsPanel, linkClass, NetworkPanel, RdsNotice, ROOT } from "./parts";

const onOff = (on: boolean) => (on ? "On" : "Off");

/** The port is inside the emulator's container. Whatever address the emulator names, the container's own works. */
function ConnectPanel({ db }: { db: TInstanceDetails }) {
  const health = useEmulatorHealth();
  const emulator = health.data ? new URL(health.data.endpoint).port : "9297";
  return (
    <ConsoleContainer title="Connect" description="The database's port is inside the emulator's container, so run this in a terminal. It asks for the master password.">
      <CopyText
        label="command"
        value={`docker run --rm -it --network container:aws-emulator-${emulator} postgres:17 psql "host=127.0.0.1 port=${db.port} user=${db.username} dbname=${db.databaseName ?? "postgres"}"`}
      />
    </ConsoleContainer>
  );
}

function LogPanel({ id, logs }: { id: string; logs: TLogFile[] }) {
  const [picked, setPicked] = useState("");
  const file = logs.find((l) => l.name === picked) ?? logs[0];
  const log = useLog(id, file.name);
  return (
    <ConsoleContainer
      title="Log"
      description={`${formatBytesText(file.size)}, written ${formatDateTime(file.writtenAt) ?? "-"}`}
      actions={
        <>
          {logs.length > 1 ? <ConsoleSelect label="Log file" className="w-64" value={file.name} options={logs.map((l) => ({ value: l.name, label: l.name }))} onChange={setPicked} /> : null}
          <RefreshButton onClick={() => log.refetch()} spinning={log.isFetching} />
        </>
      }
    >
      {log.isError ? (
        <p className="text-muted-foreground">Couldn&apos;t load the log: {log.error.message}</p>
      ) : log.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <pre tabIndex={0} aria-label={`Log file ${file.name}`} className="max-h-96 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-xs leading-5 whitespace-pre-wrap">
          {log.data.text || "The log is empty."}
        </pre>
      )}
    </ConsoleContainer>
  );
}

function Configuration({ db }: { db: TInstanceDetails }) {
  return (
    <ConsoleContainer title="Configuration">
      <KeyValueGrid
        items={[
          { label: "Class", value: db.instanceClass },
          { label: "Storage", value: db.clusterId ? "Shared by the cluster" : `${db.storage} GiB, ${db.storageType}` },
          { label: "Multi-AZ", value: onOff(db.multiAz) },
          { label: "Encryption", value: onOff(db.encrypted) },
          { label: "Deletion protection", value: onOff(db.deletionProtection) },
          { label: "Public access", value: onOff(db.publiclyAccessible) },
          { label: "Backups", value: db.backupDays ? `Kept ${pluralize(db.backupDays, "day")}, taken ${db.backupWindow} UTC` : "Off" },
          { label: "Maintenance", value: `${db.maintenanceWindow} UTC` },
          {
            label: "Parameter group",
            value: db.parameterGroups.length
              ? db.parameterGroups.map((g) => (
                  <span key={g.name}>
                    <Link href={parameterGroupHref(g.name)} className={linkClass}>
                      {g.name}
                    </Link>{" "}
                    ({g.status.replaceAll("-", " ")})
                  </span>
                ))
              : "-",
          },
        ]}
      />
    </ConsoleContainer>
  );
}

export function InstanceScreen({ id }: { id: string }) {
  const query = useInstance(id);
  const db = query.data;
  return (
    <DetailPage root={ROOT} section="Databases" sectionHref="/rds/databases" name={id} noun="database" missingCode="DATABASE_NOT_FOUND" notice={<RdsNotice />} query={query}>
      {db ? (
        <>
          {db.pending.length ? (
            <ConsoleAlert title="Changes are waiting for the next maintenance window">{db.pending.map((p) => `${p.key}: ${p.value}`).join(" · ")}</ConsoleAlert>
          ) : null}
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "Status", value: <DatabaseStatus status={db.status} /> },
                { label: "Engine", value: `${db.engine} ${db.engineVersion}` },
                { label: "Created", value: formatDateTime(db.createdAt) ?? "-" },
                { label: "Database name", value: db.databaseName ?? "-" },
                { label: "Master user", value: db.username || "-" },
                {
                  label: "Master password",
                  value: db.secretArn ? (
                    <Link href={secretHref(db.secretArn)} className={linkClass}>
                      In Secrets Manager
                    </Link>
                  ) : db.clusterId ? (
                    "The cluster's"
                  ) : (
                    "Set by whoever created it"
                  ),
                },
                { label: "Port", value: <span className="num">{db.port ?? "-"}</span> },
                ...(db.clusterId ? [{ label: "Cluster", value: <DatabaseLink id={db.clusterId} cluster /> }] : []),
                ...(db.replicaOf ? [{ label: "Replica of", value: <DatabaseLink id={db.replicaOf} cluster={false} /> }] : []),
                ...(db.replicas.length
                  ? [
                      {
                        label: "Replicas",
                        value: (
                          <span className="flex flex-wrap gap-x-3">
                            {db.replicas.map((r) => (
                              <DatabaseLink key={r} id={r} cluster={false} />
                            ))}
                          </span>
                        ),
                      },
                    ]
                  : []),
                { label: "ARN", value: <CopyText value={db.arn} label="database ARN" /> },
              ]}
            />
          </ConsoleContainer>
          {hasPsql(db.engine) && db.port !== null && db.status === "available" ? <ConnectPanel db={db} /> : null}
          <Configuration db={db} />
          <NetworkPanel vpcId={db.vpcId} subnetGroup={db.subnetGroup} subnetIds={db.subnetIds} securityGroupIds={db.securityGroupIds} zone={db.availabilityZone} />
          <EventsPanel events={db.events} />
          {db.logs.length ? <LogPanel id={id} logs={db.logs} /> : null}
          <PairsPanel title="Tags" pairs={db.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
