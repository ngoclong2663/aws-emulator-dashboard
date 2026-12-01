"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { DetailPage, ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { useVpcs } from "@/features/vpc/hooks/use-vpc";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime, pluralize } from "@/lib/format";

import { deleteSnapshotApi } from "../api/rds-api";
import { useDatabases, useParameterGroups, useParameters, useRdsMutation, useSnapshots, useSubnetGroups } from "../hooks/use-rds";
import { databaseHref, parameterGroupHref } from "../lib/status";
import type { TParameter, TParameterGroup, TSnapshot, TSubnetGroup } from "../types";
import { DatabaseLink, DatabaseStatus, linkClass, RdsNotice, ROOT } from "./parts";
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
  const vpcs = useVpcs();
  const rows = query.data?.subnetGroups ?? [];
  const vpc = (id: string | null) => vpcs.data?.vpcs.find((v) => v.id === id);
  return (
    <ListPage root={ROOT} title="Subnet groups" count={query.data ? rows.length : undefined} description="The subnets a database may live in." notice={<RdsNotice />} query={query}>
      <SimpleTable<TSubnetGroup>
        rows={rows}
        keyOf={(g) => g.name}
        empty="No subnet groups."
        columns={[
          { header: "Name", cell: (g) => <span className="font-bold">{g.name}</span> },
          { header: "Description", cell: (g) => g.description || "-" },
          { header: "Status", cell: (g) => g.status },
          {
            header: "VPC",
            cell: (g) =>
              vpc(g.vpcId) ? (
                <Link href={`/vpc/${g.vpcId}`} className={linkClass}>
                  {vpc(g.vpcId)?.name ?? g.vpcId}
                </Link>
              ) : (
                "-"
              ),
          },
          {
            header: "Subnets",
            cell: (g) =>
              g.subnets.length ? (
                <ul>
                  {g.subnets.map((s) => (
                    <li key={s.id}>
                      <span className="font-mono text-[13px]">{s.id}</span> ({s.zone})
                    </li>
                  ))}
                </ul>
              ) : (
                "None"
              ),
          },
        ]}
      />
    </ListPage>
  );
}

const isDefault = (g: TParameterGroup) => g.name.startsWith("default.");

export function ParameterGroupsScreen() {
  const query = useParameterGroups();
  const [filter, setFilter] = useState("");
  // Your own groups first: the default ones are there for every engine.
  const all = [...(query.data?.parameterGroups ?? [])].sort((a, b) => Number(isDefault(a)) - Number(isDefault(b)));
  const rows = all.filter((g) => `${g.name} ${g.family}`.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <ListPage root={ROOT} title="Parameter groups" count={query.data ? all.length : undefined} description="Engine settings." notice={<RdsNotice />} query={query}>
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find parameter groups by name or family" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TParameterGroup>
          rows={rows}
          keyOf={(g) => g.name}
          empty="No parameter group matches."
          columns={[
            {
              header: "Name",
              cell: (g) => (
                <Link href={parameterGroupHref(g.name)} className={linkClass}>
                  {g.name}
                </Link>
              ),
            },
            { header: "Family", cell: (g) => g.family },
            { header: "Kind", cell: (g) => (isDefault(g) ? "Default" : "Yours") },
            { header: "Description", cell: (g) => g.description || "-" },
          ]}
        />
      </div>
    </ListPage>
  );
}

export function ParameterGroupScreen({ name }: { name: string }) {
  const query = useParameters(name);
  const [filter, setFilter] = useState("");
  const all = query.data?.parameters ?? [];
  const rows = all.filter((p) => `${p.name} ${p.value ?? ""}`.toLowerCase().includes(filter.trim().toLowerCase()));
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
      <ConsoleContainer title="Parameters" counter={`(${all.length})`} description="The emulator knows fewer parameters than AWS.">
        <div className="flex flex-col gap-3">
          <TextFilter value={filter} onChange={setFilter} placeholder="Find parameters by name or value" countText={pluralize(rows.length, "match", "matches")} />
          <SimpleTable<TParameter>
            rows={rows}
            keyOf={(p) => p.name}
            empty="No parameter matches."
            columns={[
              {
                header: "Name",
                cell: (p) => (
                  <span className="font-bold" title={p.description ?? undefined}>
                    {p.name}
                  </span>
                ),
              },
              { header: "Value", cell: (p) => <span className="font-mono text-[13px] break-all">{p.value ?? "-"}</span> },
              { header: "Source", cell: (p) => (p.source === "user" ? "Set here" : p.source.replaceAll("-", " ")) },
              { header: "Applies", cell: (p) => (p.applyType === "dynamic" ? "At once" : "After a reboot") },
              { header: "Can change", cell: (p) => (p.modifiable ? "Yes" : "No") },
            ]}
          />
        </div>
      </ConsoleContainer>
    </DetailPage>
  );
}
