"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { Skeleton } from "@/components/ui/skeleton";
import { EmulatorUnavailable } from "@/features/emulator/components/EmulatorUnavailable";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { useDeleteParameter, useParameter, usePlainValue, useRevealValue } from "../hooks/use-parameters";
import { EditParameterDialog } from "./EditParameterDialog";
import { HistoryPanel } from "./HistoryPanel";

/** Indented when the value is a JSON object or array, otherwise as stored. */
function prettyValue(value: string): string {
  if (!/^\s*[[{]/.test(value)) return value;
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}

export function ParameterScreen({ name }: { name: string }) {
  const router = useRouter();
  const query = useParameter(name);
  const p = query.data;
  const secure = p?.type === "SecureString";
  const plain = usePlainValue(name, Boolean(p) && !secure);
  const reveal = useRevealValue(name);
  // After a save, a revealed value belongs to an older version: hide it again.
  const revealed = secure && reveal.data?.version === p?.version ? reveal.data?.value : undefined;
  const value = secure ? revealed : plain.data?.value;
  const del = useDeleteParameter();
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const err = query.error;

  const show = async () => {
    try {
      return (await reveal.mutateAsync(undefined)).value;
    } catch (e) {
      toast.error(errorMessage(e, "The value could not be read"));
      return undefined;
    }
  };
  /** Always edits the stored text, read fresh so a stale page can't overwrite a newer value unseen. */
  const edit = async () => {
    const current = secure ? await show() : (await plain.refetch()).data?.value;
    if (current !== undefined) setEditing(current);
  };

  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Configuration", href: "/ssm" }, { label: "Parameter Store", href: "/ssm" }, { label: name, mono: true }]} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="min-w-0 text-2xl leading-8 font-bold break-all">{name || "Parameter"}</h1>
        <div className="flex gap-2">
          <ConsoleButton disabled={!p} onClick={edit}>
            Edit
          </ConsoleButton>
          <ConsoleButton disabled={!p} onClick={() => setDeleting(true)}>
            Delete
          </ConsoleButton>
        </div>
      </div>

      {!name || (err instanceof ApiClientError && err.code === "PARAMETER_NOT_FOUND") ? (
        <ConsoleAlert
          type="error"
          title={name ? `Parameter ${name} doesn't exist` : "No parameter selected"}
          action={<ConsoleButton onClick={() => router.push("/ssm")}>Go to parameters</ConsoleButton>}
        >
          It may have been deleted, or the emulator restarted and lost its data.
        </ConsoleAlert>
      ) : err instanceof ApiClientError && err.status === 503 ? (
        <EmulatorUnavailable message={err.message} onRetry={() => query.refetch()} isRetrying={query.isFetching} />
      ) : query.isError ? (
        <ConsoleAlert type="error" title="Couldn't load the parameter">
          {err?.message}
        </ConsoleAlert>
      ) : !p ? (
        <Skeleton className="h-48 w-full rounded-container" />
      ) : (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: p.type },
                { label: "Tier", value: p.tier },
                { label: "Version", value: <span className="num">{p.version}</span> },
                { label: "Description", value: p.description ?? "-" },
                { label: "Last modified", value: formatDateTime(p.lastModifiedAt) ?? "-" },
                { label: "Modified by", value: p.lastModifiedBy ? <span className="break-all">{p.lastModifiedBy}</span> : "-" },
                { label: "ARN", value: <CopyText value={p.arn} label="parameter ARN" /> },
                { label: "Tags", value: p.tags.length ? p.tags.map((t) => `${t.key}=${t.value}`).join(", ") : "-" },
              ]}
            />
          </ConsoleContainer>

          <ConsoleContainer
            title="Value"
            description={secure ? "Encrypted. Your app needs WithDecryption to read it." : undefined}
            actions={
              <>
                {value !== undefined ? (
                  <ConsoleButton
                    onClick={async () => {
                      await navigator.clipboard.writeText(value);
                      toast.success("Copied value");
                    }}
                  >
                    Copy
                  </ConsoleButton>
                ) : null}
                {secure ? (
                  <ConsoleButton disabled={reveal.isPending} onClick={() => (revealed === undefined ? void show() : reveal.reset())}>
                    {revealed === undefined ? "Show" : "Hide"}
                  </ConsoleButton>
                ) : null}
              </>
            }
          >
            {plain.isError && !secure ? (
              <p className="text-muted-foreground">Couldn&apos;t read the value: {plain.error.message}</p>
            ) : value === undefined && !secure ? (
              <Skeleton className="h-10 w-full" />
            ) : (
              <pre className="max-h-96 overflow-auto rounded-lg bg-raised px-3 py-2.5 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
                {value === undefined ? "••••••••••••" : prettyValue(value)}
              </pre>
            )}
          </ConsoleContainer>

          <HistoryPanel name={name} />
        </>
      )}

      {p && editing !== null ? <EditParameterDialog parameter={p} currentValue={editing} onClose={() => setEditing(null)} /> : null}
      <ConfirmDeleteDialog
        open={deleting}
        title="Delete parameter"
        description={<>Deletes {name} with every version. There is no undo.</>}
        confirmText={name}
        pending={del.isPending}
        onOpenChange={setDeleting}
        onConfirm={async () => {
          try {
            await del.mutateAsync(name);
            toast.success(`Deleted parameter ${name}`);
            router.push("/ssm");
          } catch (e) {
            toast.error(errorMessage(e, "The parameter could not be deleted"));
          }
        }}
      />
    </PageContent>
  );
}
