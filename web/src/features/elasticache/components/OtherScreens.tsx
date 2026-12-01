"use client";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ParameterGroupsTable, ParametersPanel } from "@/components/console/ParameterTables";
import { DetailPage, ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { SubnetGroupsTable } from "@/features/vpc/components/SubnetGroupsTable";
import { formatDateTime, pluralize } from "@/lib/format";

import { useCaches, useParameterGroups, useParameters, useSnapshots, useSubnetGroups, useUsers } from "../hooks/use-elasticache";
import { parameterGroupHref } from "../lib/status";
import type { TSnapshot, TUser, TUserGroup } from "../types";
import { CacheLink, CacheNotice, CacheStatus, ROOT } from "./parts";

export function SnapshotsScreen() {
  const query = useSnapshots();
  const caches = useCaches();
  const rows = query.data?.snapshots ?? [];
  // A snapshot outlives its cache.
  const exists = (s: TSnapshot) => caches.data?.caches.some((c) => c.kind === s.kind && c.id === s.sourceId) ?? false;
  return (
    <ListPage root={ROOT} title="Snapshots" count={query.data ? rows.length : undefined} description="Copies of caches. Restoring one makes a new cache. Memcached has none." notice={<CacheNotice />} query={query}>
      <SimpleTable<TSnapshot>
        rows={rows}
        keyOf={(s) => `${s.kind} ${s.name}`}
        empty="No snapshots."
        columns={[
          { header: "Snapshot", cell: (s) => <span className="font-bold">{s.name}</span> },
          { header: "Status", cell: (s) => <CacheStatus status={s.status} /> },
          { header: "Of", cell: (s) => (exists(s) ? <CacheLink kind={s.kind} id={s.sourceId} /> : s.sourceId) },
          { header: "Taken", cell: (s) => (s.type === "automated" ? "Automatically" : s.type === "manual" ? "By hand" : s.type) },
          { header: "Engine", cell: (s) => `${s.engine} ${s.engineVersion}` },
          { header: "Node type", cell: (s) => s.nodeType ?? "-" },
          { header: "Created", cell: (s) => <span className="num">{formatDateTime(s.createdAt) ?? "-"}</span> },
        ]}
      />
    </ListPage>
  );
}

export function SubnetGroupsScreen() {
  const query = useSubnetGroups();
  const rows = query.data?.subnetGroups ?? [];
  return (
    <ListPage root={ROOT} title="Subnet groups" count={query.data ? rows.length : undefined} description="The subnets a cache may live in." notice={<CacheNotice />} query={query}>
      <SubnetGroupsTable rows={rows} />
    </ListPage>
  );
}

export function ParameterGroupsScreen() {
  const query = useParameterGroups();
  const all = query.data?.parameterGroups ?? [];
  return (
    <ListPage root={ROOT} title="Parameter groups" count={query.data ? all.length : undefined} description="Engine settings." notice={<CacheNotice />} query={query}>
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
      sectionHref="/elasticache/parameter-groups"
      name={name}
      noun="parameter group"
      missingCode="PARAMETER_GROUP_NOT_FOUND"
      notice={<CacheNotice />}
      query={query}
    >
      <ParametersPanel parameters={query.data?.parameters ?? []} isImmediate={(p) => p.changeType === "immediate"} />
    </DetailPage>
  );
}

const login = (u: TUser) =>
  u.authentication === "password" ? pluralize(u.passwordCount, "password") : u.authentication === "iam" ? "IAM" : "No password";

/** Users and their groups. AWS never returns a password. */
export function UsersScreen() {
  const query = useUsers();
  const users = query.data?.users ?? [];
  const groups = query.data?.groups ?? [];
  const caches = useCaches();
  // In the emulator a group still names the caches that were deleted.
  const cache = (kind: "group" | "serverless", id: string) =>
    caches.data && !caches.data.caches.some((c) => c.kind === kind && c.id === id) ? <span key={id}>{id} (deleted)</span> : <CacheLink key={id} kind={kind} id={id} />;
  const groupsPanel = (
    <ConsoleContainer title="User groups" counter={`(${groups.length})`} description="A cache takes its users from one.">
      <SimpleTable<TUserGroup>
        rows={groups}
        keyOf={(g) => g.id}
        empty="No user groups."
        columns={[
          { header: "Group ID", cell: (g) => <span className="font-bold">{g.id}</span> },
          { header: "Status", cell: (g) => <CacheStatus status={g.status} /> },
          { header: "Engine", cell: (g) => g.engine },
          { header: "Users", cell: (g) => g.userIds.join(", ") || "-" },
          {
            header: "Caches",
            cell: (g) =>
              g.replicationGroupIds.length + g.serverlessCacheIds.length ? (
                <span className="flex flex-wrap gap-x-3">
                  {g.replicationGroupIds.map((id) => cache("group", id))}
                  {g.serverlessCacheIds.map((id) => cache("serverless", id))}
                </span>
              ) : (
                "None"
              ),
          },
        ]}
      />
    </ConsoleContainer>
  );
  return (
    <ListPage
      root={ROOT}
      title="Users"
      count={query.data ? users.length : undefined}
      description="Who may run which commands on which keys. The emulator enforces it on connections."
      notice={<CacheNotice />}
      query={query}
      after={groupsPanel}
    >
      <SimpleTable<TUser>
        rows={users}
        keyOf={(u) => u.id}
        empty="No users."
        columns={[
          { header: "User ID", cell: (u) => <span className="font-bold">{u.id}</span> },
          { header: "Status", cell: (u) => <CacheStatus status={u.status} /> },
          { header: "Name", cell: (u) => u.name },
          { header: "Engine", cell: (u) => u.engine },
          { header: "Access", cell: (u) => <span className="font-mono text-[13px] break-all">{u.access}</span> },
          { header: "Login", cell: (u) => login(u) },
          { header: "Groups", cell: (u) => u.groupIds.join(", ") || "-" },
        ]}
      />
    </ListPage>
  );
}
