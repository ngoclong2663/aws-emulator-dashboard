"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RefreshButton } from "@/components/console/RefreshButton";
import { ResetOnLeave } from "@/components/console/ResetOnLeave";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { TextFilter } from "@/components/console/TextFilter";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ConnectPanel } from "@/features/emulator/components/ConnectPanel";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime, pluralize } from "@/lib/format";

import { useRestoreSecret, useSecretsScreen } from "../hooks/use-secrets";
import type { TSecretSummary } from "../types";
import { CreateSecretDialog, secretHref } from "./CreateSecretDialog";
import { DeleteSecretDialog } from "./DeleteSecretDialog";

const LIMITS: [string, string][] = [
  ["Secret value", "65,536 characters"],
  ["Recovery window", "7 to 30 days"],
  ["Rotation", "Needs a Lambda function"],
  ["Data", "In memory, lost on stop"],
];

type SecretsTableProps = { secrets: TSecretSummary[]; showStatus: boolean; selectedName: string | null; onSelect: (name: string) => void };

function SecretsTable({ secrets, showStatus, selectedName, onSelect }: SecretsTableProps) {
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <span className="sr-only">Select</span>
          </DataHead>
          <DataHead className="w-[32%]">Name</DataHead>
          <DataHead className="w-[26%]">Description</DataHead>
          {showStatus ? <DataHead>Status</DataHead> : null}
          <DataHead>Last changed</DataHead>
          <DataHead>Tags</DataHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {secrets.map((s) => (
          <DataRow key={s.arn} data-state={s.name === selectedName ? "selected" : undefined}>
            <TableCell>
              <input type="radio" name="secret" checked={s.name === selectedName} onChange={() => onSelect(s.name)} aria-label={`Select ${s.name}`} className="size-4 accent-primary" />
            </TableCell>
            <TableCell className="max-w-0">
              <Link href={secretHref(s.name)} title={s.name} className="block truncate font-bold text-link hover:text-link-hover hover:underline">
                {s.name}
              </Link>
            </TableCell>
            <TableCell className="max-w-0 truncate text-interactive">{s.description ?? "-"}</TableCell>
            {showStatus ? (
              <TableCell>{s.deletedAt ? <StatusIndicator type="stopped">Scheduled for deletion</StatusIndicator> : <StatusIndicator type="success">Active</StatusIndicator>}</TableCell>
            ) : null}
            <TableCell className="num text-interactive">{formatDateTime(s.lastChangedAt) ?? "-"}</TableCell>
            <TableCell className="num text-interactive">{s.tags.length || "-"}</TableCell>
          </DataRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function SecretsScreen() {
  const screen = useSecretsScreen();
  const { query, selected } = screen;
  const restore = useRestoreSecret();
  const [deleting, setDeleting] = useState(false);

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Configuration", href: "/ssm" }, { label: "Secrets Manager" }]} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <ConsoleContainer
          level={1}
          title="Secrets"
          counter={query.data ? `(${screen.secrets.length})` : undefined}
          description="Passwords and API keys, with versions and a recovery window."
          actions={
            <>
              <RefreshButton onClick={() => query.refetch()} spinning={query.isFetching} />
              {selected?.deletedAt ? (
                <ConsoleButton
                  disabled={restore.isPending}
                  onClick={async () => {
                    try {
                      await restore.mutateAsync(selected.name);
                      toast.success(`Restored secret ${selected.name}`);
                    } catch (err) {
                      toast.error(errorMessage(err, "The secret could not be restored"));
                    }
                  }}
                >
                  Restore
                </ConsoleButton>
              ) : null}
              <ConsoleButton disabled={!selected} onClick={() => setDeleting(true)}>
                Delete
              </ConsoleButton>
              <ResetOnLeave>
                <CreateSecretDialog />
              </ResetOnLeave>
            </>
          }
        >
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <TextFilter
                className="min-w-64 flex-1"
                value={screen.filter}
                onChange={screen.setFilter}
                placeholder="Find secrets by name"
                countText={pluralize(screen.visible.length, "match", "matches")}
              />
              <label className="flex cursor-pointer items-center gap-2">
                <Switch checked={screen.includeDeleted} onCheckedChange={screen.setIncludeDeleted} />
                Show scheduled for deletion
              </label>
            </div>
            {query.error instanceof ApiClientError && query.error.status === 503 ? (
              <EmulatorUnavailable message={query.error.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
            ) : query.isError ? (
              <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load secrets: {query.error.message}</p>
            ) : query.isPending ? (
              <Skeleton className="h-32 w-full" />
            ) : screen.secrets.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-10 text-center">
                <p className="font-bold">No secrets</p>
                <p className="text-muted-foreground">You don&apos;t have any secrets in this emulator.</p>
                <ResetOnLeave>
                  <CreateSecretDialog variant="normal" />
                </ResetOnLeave>
              </div>
            ) : screen.visible.length === 0 ? (
              <p className="py-10 text-center text-muted-foreground">No secret name contains “{screen.filter}”.</p>
            ) : (
              <SecretsTable secrets={screen.visible} showStatus={screen.includeDeleted} selectedName={selected?.name ?? null} onSelect={screen.setSelectedName} />
            )}
          </div>
        </ConsoleContainer>
        <ConnectPanel rows={LIMITS} />
      </div>
      {deleting && selected ? <DeleteSecretDialog name={selected.name} onClose={() => setDeleting(false)} onDeleted={() => screen.setSelectedName(null)} /> : null}
    </PageContent>
  );
}
