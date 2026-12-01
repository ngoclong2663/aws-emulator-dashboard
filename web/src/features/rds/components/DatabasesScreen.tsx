"use client";

import { useRouter } from "next/navigation";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { formatDateTime, pluralize } from "@/lib/format";

import { useDatabases } from "../hooks/use-rds";
import type { TCluster, TInstance } from "../types";
import { DatabaseLink, DatabaseStatus, RdsNotice, ROOT } from "./parts";

type TRow = { key: string; depth: number; cluster: TCluster | null; instance: TInstance | null; role: string };

/** Clusters with their members under them, then the instances on their own: the AWS console's order. */
function toRows(instances: TInstance[], clusters: TCluster[]): TRow[] {
  const members = clusters.flatMap((c): TRow[] => [
    { key: `cluster ${c.id}`, depth: 0, cluster: c, instance: null, role: "Cluster" },
    ...instances
      .filter((i) => i.clusterId === c.id)
      .map((i): TRow => ({ key: i.id, depth: 1, cluster: null, instance: i, role: c.members.find((m) => m.id === i.id)?.writer ? "Writer" : "Reader" })),
  ]);
  // A member whose cluster isn't listed still shows.
  const own = instances.filter((i) => !clusters.some((c) => c.id === i.clusterId));
  return [...members, ...own.map((i): TRow => ({ key: i.id, depth: 0, cluster: null, instance: i, role: "Instance" }))];
}

export function DatabasesScreen() {
  const router = useRouter();
  const query = useDatabases();
  const rows = query.data ? toRows(query.data.instances, query.data.clusters) : [];
  const create = (
    <ConsoleButton variant="primary" onClick={() => router.push("/rds/databases/create")}>
      Create database
    </ConsoleButton>
  );
  return (
    <ListPage root={ROOT} title="Databases" count={query.data ? rows.length : undefined} description="Instances and clusters. Clusters are created by your infrastructure code or the AWS CLI." notice={<RdsNotice />} query={query} actions={create}>
      <SimpleTable<TRow>
        rows={rows}
        keyOf={(r) => r.key}
        empty="No databases."
        columns={[
          {
            header: "Identifier",
            cell: (r) => (
              <span className={r.depth ? "pl-5" : undefined}>
                <DatabaseLink id={(r.cluster ?? r.instance)?.id ?? ""} cluster={r.cluster !== null} />
              </span>
            ),
          },
          { header: "Status", cell: (r) => <DatabaseStatus status={(r.cluster ?? r.instance)?.status ?? ""} /> },
          { header: "Role", cell: (r) => r.role },
          { header: "Engine", cell: (r) => `${(r.cluster ?? r.instance)?.engine} ${(r.cluster ?? r.instance)?.engineVersion}` },
          { header: "Size", cell: (r) => r.instance?.instanceClass ?? pluralize(r.cluster?.members.length ?? 0, "instance") },
          { header: "Zone", cell: (r) => r.instance?.availabilityZone ?? "-" },
          { header: "Created", cell: (r) => <span className="num">{formatDateTime((r.cluster ?? r.instance)?.createdAt ?? null) ?? "-"}</span> },
        ]}
      />
    </ListPage>
  );
}
