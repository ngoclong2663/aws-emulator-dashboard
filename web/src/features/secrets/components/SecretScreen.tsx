"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { useRestoreSecret, useRetrieveValue, useSecret, useSecretVersions } from "../hooks/use-secrets";
import { jsonToPairs } from "../pairs";
import type { TSecretValue } from "../types";
import { DeleteSecretDialog } from "./DeleteSecretDialog";
import { EditDetailsDialog, NewValueDialog } from "./EditSecretDialogs";

function ValueView({ value }: { value: TSecretValue }) {
  if (value.value === null) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-counter">Binary value, as Base64</p>
        <pre className="max-h-96 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] break-all whitespace-pre-wrap">{value.binary}</pre>
      </div>
    );
  }
  const pairs = jsonToPairs(value.value);
  if (pairs?.length) return <KeyValueGrid items={pairs.map((p) => ({ label: p.key, value: <CopyText value={p.value} label={p.key} /> }))} />;
  return <pre className="max-h-96 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">{value.value}</pre>;
}

function VersionsPanel({ id, deleted, onRead }: { id: string; deleted: boolean; onRead: (stage: string) => void }) {
  const query = useSecretVersions(id);
  const versions = query.data?.versions ?? [];
  return (
    <ConsoleContainer title="Versions" counter={query.data ? `(${versions.length})` : undefined} description="Apps read AWSCURRENT unless they ask for another stage.">
      {query.isError ? (
        <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the versions: {query.error.message}</p>
      ) : query.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : versions.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">This secret has no value yet.</p>
      ) : (
        <Table>
          <TableHeader className="[&_tr]:border-border">
            <TableRow className="hover:bg-transparent">
              <DataHead>Version ID</DataHead>
              <DataHead>Stages</DataHead>
              <DataHead>Created</DataHead>
              <DataHead>
                <span className="sr-only">Actions</span>
              </DataHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {versions.map((v) => (
              <DataRow key={v.id}>
                <TableCell className="font-mono text-[13px]">{v.id}</TableCell>
                <TableCell className="text-interactive">{v.stages.join(", ") || "None (deprecated)"}</TableCell>
                <TableCell className="num text-interactive">{formatDateTime(v.createdAt) ?? "-"}</TableCell>
                <TableCell className="text-right">
                  {v.stages[0] && !deleted ? (
                    <ConsoleButton variant="link" className="h-auto py-0" aria-label={`Retrieve ${v.stages[0]}`} onClick={() => onRead(v.stages[0])}>
                      Retrieve
                    </ConsoleButton>
                  ) : null}
                </TableCell>
              </DataRow>
            ))}
          </TableBody>
        </Table>
      )}
    </ConsoleContainer>
  );
}

export function SecretScreen({ id }: { id: string }) {
  const router = useRouter();
  const query = useSecret(id);
  const s = query.data;
  const retrieve = useRetrieveValue(id);
  const restore = useRestoreSecret();
  const [dialog, setDialog] = useState<"details" | "delete" | null>(null);
  const [editing, setEditing] = useState<{ current?: string } | null>(null);
  const err = query.error;
  const deleted = Boolean(s?.deletedAt);
  // A secret scheduled for deletion can't be read, so a value retrieved earlier is hidden too.
  const shown = deleted ? undefined : retrieve.data;

  const read = async (stage: string) => {
    try {
      return await retrieve.mutateAsync(stage);
    } catch (e) {
      toast.error(errorMessage(e, "The value could not be read"));
      return null;
    }
  };
  /** Starts from the current text. A secret with no value, or a binary one, starts empty. */
  const editValue = async () => {
    try {
      const current = await retrieve.mutateAsync("AWSCURRENT");
      setEditing({ current: current.value ?? undefined });
    } catch (e) {
      if (e instanceof ApiClientError && e.code === "SECRET_VALUE_NOT_FOUND") setEditing({});
      else toast.error(errorMessage(e, "The value could not be read"));
    }
  };

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Configuration", href: "/ssm" }, { label: "Secrets Manager", href: "/secrets" }, { label: s?.name ?? id, mono: true }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{s?.name ?? (id || "Secret")}</h1>
        <div className="flex gap-2">
          <ConsoleButton disabled={!s || deleted} onClick={() => setDialog("details")}>
            Edit details
          </ConsoleButton>
          <ConsoleButton disabled={!s} onClick={() => setDialog("delete")}>
            Delete
          </ConsoleButton>
        </div>
      </div>

      {!id || (err instanceof ApiClientError && err.code === "SECRET_NOT_FOUND") ? (
        <ConsoleAlert
          type="error"
          title={id ? `Secret ${id} doesn't exist` : "No secret selected"}
          action={<ConsoleButton onClick={() => router.push("/secrets")}>Go to secrets</ConsoleButton>}
        >
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the secret">
          {err?.message}
        </ConsoleAlert>
      ) : !s ? (
        <Skeleton className="h-48 w-full rounded-container" />
      ) : (
        <>
          {deleted ? (
            <ConsoleAlert
              type="warning"
              title="Scheduled for deletion"
              action={
                <ConsoleButton
                  disabled={restore.isPending}
                  onClick={async () => {
                    try {
                      await restore.mutateAsync(id);
                      toast.success(`Restored secret ${s.name}`);
                    } catch (e) {
                      toast.error(errorMessage(e, "The secret could not be restored"));
                    }
                  }}
                >
                  Restore
                </ConsoleButton>
              }
            >
              Deletion was requested on {formatDateTime(s.deletedAt)}. Its value can&apos;t be read or changed until you restore it.
            </ConsoleAlert>
          ) : null}
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Description", value: s.description ?? "-" },
                { label: "Last changed", value: formatDateTime(s.lastChangedAt) ?? "-" },
                { label: "Last accessed (day)", value: s.lastAccessedAt?.slice(0, 10) ?? "-" },
                { label: "Created", value: formatDateTime(s.createdAt) ?? "-" },
                { label: "Rotation", value: s.rotationEnabled ? "On" : "Not configured" },
                { label: "Tags", value: s.tags.length ? s.tags.map((t) => `${t.key}=${t.value}`).join(", ") : "-" },
                { label: "ARN", value: <CopyText value={s.arn} label="secret ARN" /> },
              ]}
            />
          </ConsoleContainer>
          <ConsoleContainer
            title="Secret value"
            description={shown ? `${shown.stages.join(", ")}, version ${shown.versionId}` : "Hidden until you retrieve it."}
            actions={
              <>
                {shown?.value ? (
                  <ConsoleButton
                    onClick={async () => {
                      await navigator.clipboard.writeText(shown.value ?? "");
                      toast.success("Copied secret value");
                    }}
                  >
                    Copy
                  </ConsoleButton>
                ) : null}
                <ConsoleButton disabled={deleted || retrieve.isPending} onClick={editValue}>
                  Edit
                </ConsoleButton>
                <ConsoleButton disabled={deleted || retrieve.isPending} onClick={() => (shown ? retrieve.reset() : void read("AWSCURRENT"))}>
                  {shown ? "Hide" : "Retrieve secret value"}
                </ConsoleButton>
              </>
            }
          >
            {shown ? <ValueView value={shown} /> : <p className="font-mono text-counter">••••••••••••</p>}
          </ConsoleContainer>
          <VersionsPanel id={id} deleted={deleted} onRead={(stage) => void read(stage)} />
        </>
      )}

      {s && dialog === "details" ? <EditDetailsDialog secret={s} onClose={() => setDialog(null)} /> : null}
      {s && dialog === "delete" ? (
        <DeleteSecretDialog
          name={s.name}
          onClose={() => setDialog(null)}
          onDeleted={(forced) => {
            retrieve.reset();
            if (forced) router.push("/secrets");
          }}
        />
      ) : null}
      {editing ? <NewValueDialog id={id} current={editing.current} onClose={() => setEditing(null)} onSaved={() => retrieve.reset()} /> : null}
    </PageContent>
  );
}
