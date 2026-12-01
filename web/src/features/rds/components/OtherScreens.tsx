"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ParameterGroupsTable, ParametersPanel } from "@/components/console/ParameterTables";
import { DetailPage, ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { SubnetGroupsTable } from "@/features/vpc/components/SubnetGroupsTable";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { deleteSnapshotApi } from "../api/rds-api";
import { useDatabases, useParameterGroups, useParameters, useRdsMutation, useSnapshots, useSubnetGroups } from "../hooks/use-rds";
import { databaseHref, parameterGroupHref } from "../lib/status";
import type { TSnapshot } from "../types";
import { DatabaseLink, DatabaseStatus, RdsNotice, ROOT } from "./parts";
import { RestoreDialog } from "./SnapshotDialogs";

/** Clusters' snapshots are read only, and automated ones go with their database. */
export function SnapshotsScreen() {
  const router = useRouter();
  const [restoring, setRestoring] = useState<TSnapshot | null>(null);
  const [deleting, setDeleting] = useState<TSnapshot | null>(null);
  const del = useRdsMutation(deleteSnapshotApi);
  const query = useSnapshots();
  const databases = useDatabases();
  const rows = query.data?.snapshots ?? [];
  // A snapshot outlives its database.
  const exists = (s: TSnapshot) => (s.kind === "cluster" ? databases.data?.clusters : databases.data?.instances)?.some((d) => d.id === s.sourceId) ?? false;
  return (
    <ListPage root={ROOT} title="Snapshots" count={query.data ? rows.length : undefined} description="Copies of databases. Restoring one makes a new database." notice={<RdsNotice />} query={query}>
      <SimpleTable<TSnapshot>
        rows={rows}
        keyOf={(s) => `${s.kind} ${s.id}`}
        empty="No snapshots."
        columns={[
          { header: "Snapshot", cell: (s) => <span className="font-bold">{s.id}</span> },
          { header: "Status", cell: (s) => <DatabaseStatus status={s.status} /> },
          { header: "Of", cell: (s) => (exists(s) ? <DatabaseLink id={s.sourceId} cluster={s.kind === "cluster"} /> : s.sourceId) },
          { header: "Taken", cell: (s) => (s.type === "automated" ? "Automatically" : s.type === "manual" ? "By hand" : s.type) },
          { header: "Engine", cell: (s) => `${s.engine} ${s.engineVersion}` },
          { header: "Storage", numeric: true, cell: (s) => (s.kind === "cluster" ? "-" : `${s.storage} GiB`) },
          { header: "Created", cell: (s) => <span className="num">{formatDateTime(s.createdAt) ?? "-"}</span> },
          {
            header: "Actions",
            cell: (s) =>
              s.kind === "instance" ? (
                <span className="flex justify-end gap-3">
                  <RowAction label={`Restore ${s.id}`} disabled={s.status !== "available" || databases.isPending} onClick={() => setRestoring(s)}>
                    Restore
                  </RowAction>
                  {s.type === "manual" ? (
                    <RowAction label={`Delete ${s.id}`} disabled={s.status !== "available"} onClick={() => setDeleting(s)}>
                      Delete
                    </RowAction>
                  ) : null}
                </span>
              ) : null,
          },
        ]}
      />
      {restoring ? (
        <RestoreDialog
          snapshot={restoring}
          sourceExists={exists(restoring)}
          onClose={() => setRestoring(null)}
          onRestored={(id) => {
            setRestoring(null);
            router.push(databaseHref(id, false));
          }}
        />
      ) : null}
      <ConfirmDeleteDialog
        key={deleting?.id ?? ""}
        open={deleting !== null}
        title="Delete snapshot"
        description={<>Deletes {deleting?.id}. There is no undo. Databases restored from it stay.</>}
        confirmText={deleting?.id ?? ""}
        pending={del.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await del.mutateAsync(deleting.id);
            toast.success(`Deleted snapshot ${deleting.id}`);
            setDeleting(null);
          } catch (err) {
            toast.error(errorMessage(err, "The snapshot could not be deleted"));
          }
        }}
      />
    </ListPage>
  );
}

export function SubnetGroupsScreen() {
  const query = useSubnetGroups();
  const rows = query.data?.subnetGroups ?? [];
  return (
    <ListPage root={ROOT} title="Subnet groups" count={query.data ? rows.length : undefined} description="The subnets a database may live in." notice={<RdsNotice />} query={query}>
      <SubnetGroupsTable rows={rows} />
    </ListPage>
  );
}

export function ParameterGroupsScreen() {
  const query = useParameterGroups();
  const all = query.data?.parameterGroups ?? [];
  return (
    <ListPage root={ROOT} title="Parameter groups" count={query.data ? all.length : undefined} description="Engine settings." notice={<RdsNotice />} query={query}>
      <ParameterGroupsTable groups={all} hrefOf={parameterGroupHref} />
    </ListPage>
  );
}

export function ParameterGroupScreen({ name }: { name: string }) {
  const query = useParameters(name);
  return (
    <DetailPage
      root={ROOT}
      section="Parameter groups"
      sectionHref="/rds/parameter-groups"
      name={name}
      noun="parameter group"
      missingCode="PARAMETER_GROUP_NOT_FOUND"
      notice={<RdsNotice />}
      query={query}
    >
      <ParametersPanel parameters={query.data?.parameters ?? []} isImmediate={(p) => p.applyType === "dynamic"} />
    </DetailPage>
  );
}
