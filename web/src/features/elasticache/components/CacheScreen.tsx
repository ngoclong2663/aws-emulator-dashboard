"use client";

import Link from "next/link";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { useEmulatorHealth } from "@/features/emulator/hooks/use-emulator-health";
import { EventsPanel, NetworkPanel } from "@/features/rds/components/parts";
import { formatDateTime, pluralize } from "@/lib/format";

import { useCache } from "../hooks/use-elasticache";
import { connectCommand, silence } from "../lib/connect";
import { KIND_NAME, parameterGroupHref, sizeText } from "../lib/status";
import type { TCacheDetails, TCacheKind, TNode, TShard } from "../types";
import { CacheLink, CacheNotice, CacheStatus, EndpointText, linkClass, ROOT } from "./parts";

const onOff = (on: boolean) => (on ? "On" : "Off");
const AUTH: Record<TCacheDetails["auth"], string> = { none: "None", token: "AUTH token", users: "Users" };

/** The answer to "why is my connection refused". */
function AccessAlert({ cache }: { cache: TCacheDetails }) {
  const nothing = silence(cache);
  if (nothing) return <ConsoleAlert title="Nothing answers">{nothing}</ConsoleAlert>;
  if (cache.access !== false) return null;
  return (
    <ConsoleAlert type="warning" title="Its security groups refuse connections">
      AWS Emulator enforces them. None has an inbound rule for TCP port 6379. If the cache was created with another port, that one must be allowed instead: the emulator doesn&apos;t say which. Here any source opens it; AWS
      checks the source too.
    </ConsoleAlert>
  );
}

function ConnectPanel({ cache }: { cache: TCacheDetails }) {
  const health = useEmulatorHealth();
  const command = connectCommand(cache, health.data ? new URL(health.data.endpoint).port : "9297");
  if (!command) return null;
  const how = cache.auth === "users" ? " Replace USER with one of its users. It asks for the password." : cache.auth === "token" ? " It asks for the AUTH token." : "";
  return (
    <ConsoleContainer title="Connect" description={`The endpoint is inside the emulator's container, so run this in a terminal.${how}`}>
      <CopyText label="command" value={command} />
    </ConsoleContainer>
  );
}

type TRow = TNode & { key: string; shard: TShard };

function NodesPanel({ cache }: { cache: TCacheDetails }) {
  const rows = cache.shards.flatMap((shard) => shard.nodes.map((n): TRow => ({ ...n, key: `${shard.id} ${n.id}`, shard })));
  const group = cache.kind === "group";
  return (
    <ConsoleContainer title="Nodes" counter={`(${rows.length})`}>
      <SimpleTable<TRow>
        rows={rows}
        keyOf={(n) => n.key}
        empty="No nodes yet."
        columns={[
          { header: "Node", cell: (n) => (group ? <CacheLink kind="cluster" id={n.id} /> : <span className="font-bold">{n.id}</span>) },
          ...(cache.clusterMode ? [{ header: "Shard", cell: (n: TRow) => (n.shard.slots ? `${n.shard.id} (slots ${n.shard.slots})` : n.shard.id) }] : []),
          // AWS names no roles with cluster mode.
          ...(group && !cache.clusterMode ? [{ header: "Role", cell: (n: TRow) => (n.role === "primary" ? "Primary" : n.role === "replica" ? "Replica" : "-") }] : []),
          { header: "Status", cell: (n) => <CacheStatus status={n.status} /> },
          { header: "Zone", cell: (n) => n.zone ?? "-" },
          { header: "Endpoint", cell: (n) => <EndpointText endpoint={n.endpoint} /> },
        ]}
      />
    </ConsoleContainer>
  );
}

function Configuration({ cache }: { cache: TCacheDetails }) {
  return (
    <ConsoleContainer title="Configuration">
      <KeyValueGrid
        items={[
          { label: "Encryption in transit (TLS)", value: onOff(cache.tls) },
          { label: "Encryption at rest", value: onOff(cache.encrypted) },
          { label: "Authentication", value: cache.auth === "users" ? `Users of ${cache.userGroupIds.join(", ")}` : AUTH[cache.auth] },
          ...(cache.kind === "group"
            ? [
                { label: "Automatic failover", value: onOff(cache.automaticFailover) },
                { label: "Multi-AZ", value: onOff(cache.multiAz) },
              ]
            : []),
          ...(cache.engine === "memcached" && cache.kind === "cluster"
            ? []
            : [{ label: "Backups", value: cache.backupDays ? `Kept ${pluralize(cache.backupDays, "day")}${cache.backupWindow ? `, taken ${cache.backupWindow} UTC` : ""}` : "Off" }]),
          ...(cache.maintenanceWindow ? [{ label: "Maintenance", value: `${cache.maintenanceWindow} UTC` }] : []),
          ...(cache.parameterGroup
            ? [
                {
                  label: "Parameter group",
                  value: (
                    <span>
                      <Link href={parameterGroupHref(cache.parameterGroup.name)} className={linkClass}>
                        {cache.parameterGroup.name}
                      </Link>{" "}
                      ({cache.parameterGroup.status.replaceAll("-", " ")})
                    </span>
                  ),
                },
              ]
            : []),
        ]}
      />
    </ConsoleContainer>
  );
}

export function CacheScreen({ kind, id }: { kind: TCacheKind; id: string }) {
  const query = useCache(kind, id);
  const c = query.data;
  return (
    <DetailPage root={ROOT} section="Caches" sectionHref="/elasticache/caches" name={id} noun="cache" missingCode="CACHE_NOT_FOUND" notice={<CacheNotice />} query={query}>
      {c ? (
        <>
          {c.pending.length ? <ConsoleAlert title="Changes are waiting">{c.pending.map((p) => `${p.key}: ${p.value}`).join(" · ")}</ConsoleAlert> : null}
          <AccessAlert cache={c} />
          <ConsoleContainer title="Summary">
            <KeyValueGrid
              items={[
                { label: "Status", value: <CacheStatus status={c.status} /> },
                { label: "Engine", value: `${c.engine} ${c.engineVersion}` },
                { label: "Created", value: formatDateTime(c.createdAt) ?? "-" },
                { label: "Kind", value: c.groupId ? "Node of a replication group" : KIND_NAME[c.kind] },
                ...(c.groupId ? [{ label: "Replication group", value: <CacheLink kind="group" id={c.groupId} /> }] : []),
                { label: "Size", value: sizeText(c) },
                { label: "Node type", value: c.nodeType ?? "-" },
                ...(c.kind === "group" ? [{ label: "Cluster mode", value: onOff(c.clusterMode) }] : []),
                ...(c.primary ? [{ label: c.kind === "group" ? "Primary endpoint" : "Endpoint", value: <EndpointText endpoint={c.primary} /> }] : []),
                ...(c.reader ? [{ label: "Reader endpoint", value: <EndpointText endpoint={c.reader} /> }] : []),
                ...(c.configuration ? [{ label: "Configuration endpoint", value: <EndpointText endpoint={c.configuration} /> }] : []),
                ...(c.description ? [{ label: "Description", value: c.description }] : []),
                { label: "ARN", value: <CopyText value={c.arn} label="cache ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ConnectPanel cache={c} />
          {c.kind === "serverless" ? null : <NodesPanel cache={c} />}
          <Configuration cache={c} />
          <NetworkPanel
            vpcId={c.vpcId}
            subnetGroup={c.subnetGroup}
            subnetIds={c.subnetIds}
            securityGroupIds={c.securityGroupIds}
            description={c.vpcId ? "Security groups are enforced on connections." : "Without a subnet group, the emulator puts it in no VPC, and everyone can connect."}
          />
          <EventsPanel events={c.events} />
          <PairsPanel title="Tags" pairs={c.tags} empty="No tags." />
        </>
      ) : null}
    </DetailPage>
  );
}
