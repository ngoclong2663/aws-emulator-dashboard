"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCwIcon } from "lucide-react";

import { PageContent } from "@/components/app-shell/AppShell";
import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { formatDateTime, pluralize } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useFilteredSelection } from "../hooks/use-filtered-selection";
import { useDeletePolicy, useDeleteRole, useDeleteUser } from "../hooks/use-iam-mutations";
import { usePolicies, useRoles, useUsers } from "../hooks/use-iam-queries";
import type { TPolicyScope, TPolicySummary, TRoleSummary, TUserSummary } from "../types";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { CreatePolicyDialog, CreateRoleDialog, CreateUserDialog } from "./CreateDialogs";
import { IamEvaluationNotice } from "./IamEvaluationNotice";
import { policyHref } from "./PermissionsPanel";

type TColumn<TItem> = { header: string; numeric?: boolean; cell: (item: TItem) => ReactNode };

type ListBodyProps<TItem> = {
  query: { isPending: boolean; isError: boolean; error: Error | null; refetch: () => unknown; isFetching: boolean };
  items: TItem[];
  visibleCount: number;
  filter: string;
  emptyText: string;
  columns: TColumn<TItem>[];
  nameOf: (item: TItem) => string;
  selectedName: string | null;
  onSelect: (name: string) => void;
  canSelect?: (item: TItem) => boolean;
};

/** Error, loading, empty and table states shared by the IAM lists. */
function ListBody<TItem>(p: ListBodyProps<TItem>) {
  if (p.query.error instanceof ApiClientError && p.query.error.status === 503) {
    return <EmulatorUnavailable message={p.query.error.message} onRetry={() => p.query.refetch()} isRetrying={p.query.isFetching} />;
  }
  if (p.query.isError) return <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load: {p.query.error?.message}</p>;
  if (p.query.isPending) return <Skeleton className="h-32 w-full" />;
  if (p.visibleCount === 0) {
    return <p className="py-10 text-center text-muted-foreground">{p.filter ? `Nothing matches “${p.filter}”.` : p.emptyText}</p>;
  }
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <span className="sr-only">Select</span>
          </DataHead>
          {p.columns.map((c) => (
            <DataHead key={c.header} numeric={c.numeric}>
              {c.header}
            </DataHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {p.items.map((item) => {
          const name = p.nameOf(item);
          const selectable = p.canSelect?.(item) ?? true;
          return (
            <DataRow key={name} data-state={name === p.selectedName ? "selected" : undefined}>
              <TableCell>
                <input
                  type="radio"
                  name="iam-row"
                  checked={name === p.selectedName}
                  disabled={!selectable}
                  onChange={() => p.onSelect(name)}
                  aria-label={`Select ${name}`}
                  className="size-4 accent-primary disabled:opacity-40"
                />
              </TableCell>
              {p.columns.map((c) => (
                <TableCell key={c.header} className={cn(c.numeric && "num text-right")}>
                  {c.cell(item)}
                </TableCell>
              ))}
            </DataRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

const linkClass = "font-bold text-link hover:text-link-hover hover:underline";
const toastError = (err: unknown, fallback: string) => toast.error(err instanceof ApiClientError ? err.message : fallback);

function RefreshButton({ onClick, spinning }: { onClick: () => void; spinning: boolean }) {
  return (
    <ConsoleButton variant="icon" aria-label="Refresh" onClick={onClick} disabled={spinning} className="border-link text-link">
      <RefreshCwIcon className={cn(spinning && "animate-spin")} />
    </ConsoleButton>
  );
}

export function UsersScreen() {
  const query = useUsers();
  const users = query.data?.users ?? [];
  const list = useFilteredSelection<TUserSummary>(users, (u) => u.name);
  const [deleting, setDeleting] = useState(false);
  const del = useDeleteUser();

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "IAM", href: "/iam/users" }, { label: "Users" }]} />
      <IamEvaluationNotice />
      <ConsoleContainer
        level={1}
        title="Users"
        counter={query.data ? `(${users.length})` : undefined}
        description="Identities with long-term access keys. Create one per app or test to check what its policies allow."
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <ConsoleButton disabled={!list.selected} onClick={() => setDeleting(true)}>
              Delete
            </ConsoleButton>
            <CreateUserDialog />
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <TextFilter value={list.filter} onChange={list.setFilter} placeholder="Find users by name" countText={pluralize(list.visible.length, "match", "matches")} />
          <ListBody
            query={query}
            items={list.visible}
            visibleCount={list.visible.length}
            filter={list.filter}
            emptyText="No users."
            nameOf={(u) => u.name}
            selectedName={list.selected?.name ?? null}
            onSelect={list.setSelectedName}
            canSelect={(u) => !u.isEmulatorUser}
            columns={[
              {
                header: "User name",
                cell: (u) => (
                  <Link href={`/iam/users/${encodeURIComponent(u.name)}`} className={linkClass}>
                    {u.name}
                  </Link>
                ),
              },
              { header: "Path", cell: (u) => <span className="font-mono text-[13px] text-interactive">{u.path}</span> },
              { header: "Note", cell: (u) => (u.isEmulatorUser ? <span className="text-counter">The console&apos;s own identity: full access</span> : <span className="text-counter">-</span>) },
              { header: "Created", cell: (u) => <span className="num text-interactive">{u.isEmulatorUser ? "-" : (formatDateTime(u.createdAt) ?? "-")}</span> },
            ]}
          />
        </div>
      </ConsoleContainer>
      <ConfirmDeleteDialog
        open={deleting && Boolean(list.selected)}
        title="Delete user"
        description={<>Deletes {list.selected?.name} after removing its groups, policies and access keys. There is no undo.</>}
        confirmText={list.selected?.name ?? ""}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(list.selected?.name ?? "");
            toast.success(`Deleted user ${list.selected?.name}`);
            setDeleting(false);
            list.setSelectedName(null);
          } catch (err) {
            toastError(err, "The user could not be deleted");
          }
        }}
      />
    </PageContent>
  );
}

export function RolesScreen() {
  const query = useRoles();
  const roles = query.data?.roles ?? [];
  const list = useFilteredSelection<TRoleSummary>(roles, (r) => r.name);
  const [deleting, setDeleting] = useState(false);
  const del = useDeleteRole();

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "IAM", href: "/iam/users" }, { label: "Roles" }]} />
      <ConsoleContainer
        level={1}
        title="Roles"
        counter={query.data ? `(${roles.length})` : undefined}
        description="Identities that services or users assume for temporary credentials."
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <ConsoleButton disabled={!list.selected} onClick={() => setDeleting(true)}>
              Delete
            </ConsoleButton>
            <CreateRoleDialog />
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <TextFilter value={list.filter} onChange={list.setFilter} placeholder="Find roles by name" countText={pluralize(list.visible.length, "match", "matches")} />
          <ListBody
            query={query}
            items={list.visible}
            visibleCount={list.visible.length}
            filter={list.filter}
            emptyText="No roles."
            nameOf={(r) => r.name}
            selectedName={list.selected?.name ?? null}
            onSelect={list.setSelectedName}
            canSelect={(r) => !r.serviceLinked}
            columns={[
              {
                header: "Role name",
                cell: (r) => (
                  <Link href={`/iam/roles/${encodeURIComponent(r.name)}`} className={linkClass}>
                    {r.name}
                  </Link>
                ),
              },
              {
                header: "Trusted entities",
                cell: (r) => <span className="text-interactive">{r.serviceLinked ? "AWS service (service-linked role)" : r.trustedEntities.join(", ") || "-"}</span>,
              },
              { header: "Description", cell: (r) => <span className="text-interactive">{r.description ?? "-"}</span> },
              { header: "Created", cell: (r) => <span className="num text-interactive">{formatDateTime(r.createdAt) ?? "-"}</span> },
            ]}
          />
        </div>
      </ConsoleContainer>
      <ConfirmDeleteDialog
        open={deleting && Boolean(list.selected)}
        title="Delete role"
        description={<>Deletes {list.selected?.name} after detaching its policies. There is no undo.</>}
        confirmText={list.selected?.name ?? ""}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(list.selected?.name ?? "");
            toast.success(`Deleted role ${list.selected?.name}`);
            setDeleting(false);
            list.setSelectedName(null);
          } catch (err) {
            toastError(err, "The role could not be deleted");
          }
        }}
      />
    </PageContent>
  );
}

export function PoliciesScreen() {
  const router = useRouter();
  const [scope, setScope] = useState<TPolicyScope>("local");
  const query = usePolicies(scope);
  const policies = query.data?.policies ?? [];
  const list = useFilteredSelection<TPolicySummary>(policies, (p) => p.name);
  const [deleting, setDeleting] = useState(false);
  const del = useDeletePolicy();

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "IAM", href: "/iam/users" }, { label: "Policies" }]} />
      <ConsoleContainer
        level={1}
        title="Policies"
        counter={query.data ? `(${policies.length})` : undefined}
        description="Managed policies you can attach to users and roles."
        actions={
          <>
            <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
            <ConsoleButton disabled={!list.selected || scope === "aws"} onClick={() => setDeleting(true)}>
              Delete
            </ConsoleButton>
            <CreatePolicyDialog />
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div role="radiogroup" aria-label="Policy type" className="flex gap-6">
            {(
              [
                ["local", "Customer managed"],
                ["aws", "AWS managed"],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex cursor-pointer items-center gap-2 font-bold">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === value}
                  onChange={() => {
                    setScope(value);
                    list.setSelectedName(null);
                  }}
                  className="size-4 accent-primary"
                />
                {label}
              </label>
            ))}
          </div>
          <TextFilter value={list.filter} onChange={list.setFilter} placeholder="Find policies by name" countText={pluralize(list.visible.length, "match", "matches")} />
          <ListBody
            query={query}
            items={list.visible.slice(0, 300)}
            visibleCount={list.visible.length}
            filter={list.filter}
            emptyText={scope === "local" ? "No customer managed policies yet." : "No AWS managed policies."}
            nameOf={(p) => p.name}
            selectedName={list.selected?.name ?? null}
            onSelect={list.setSelectedName}
            canSelect={() => scope === "local"}
            columns={[
              {
                header: "Policy name",
                cell: (p) => (
                  <button type="button" onClick={() => router.push(policyHref(p.arn))} className={linkClass}>
                    {p.name}
                  </button>
                ),
              },
              { header: "Type", cell: (p) => <span className="text-interactive">{p.awsManaged ? "AWS managed" : "Customer managed"}</span> },
              { header: "Attached entities", numeric: true, cell: (p) => p.attachmentCount },
              { header: "Updated", cell: (p) => <span className="num text-interactive">{formatDateTime(p.updatedAt) ?? "-"}</span> },
            ]}
          />
        </div>
      </ConsoleContainer>
      <ConfirmDeleteDialog
        open={deleting && Boolean(list.selected)}
        title="Delete policy"
        description={<>Detaches {list.selected?.name} from every user, role and group, then deletes it. There is no undo.</>}
        confirmText={list.selected?.name ?? ""}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(list.selected?.arn ?? "");
            toast.success(`Deleted policy ${list.selected?.name}`);
            setDeleting(false);
            list.setSelectedName(null);
          } catch (err) {
            toastError(err, "The policy could not be deleted");
          }
        }}
      />
    </PageContent>
  );
}
