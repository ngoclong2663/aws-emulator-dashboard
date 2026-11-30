"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { createVersionApi, deleteVersionApi, setDefaultVersionApi } from "../api/iam-api";
import { useIamMutation } from "../hooks/use-iam-mutations";
import { useVersions } from "../hooks/use-iam-queries";
import type { TPolicyVersion } from "../types";
import { JsonBlock } from "./JsonBlock";
import { PolicyEditorDialog } from "./PolicyEditorDialog";

/** An AWS limit, enforced by the emulator. */
const MAX_VERSIONS = 5;

export function VersionsPanel({ arn, readOnly }: { arn: string; readOnly: boolean }) {
  const query = useVersions(arn);
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const create = useIamMutation((document: string) => createVersionApi(arn, document));
  const act = useIamMutation((run: () => Promise<unknown>) => run());
  const versions = query.data?.versions ?? [];
  const current = versions.find((v) => v.isDefault);
  const shown = versions.find((v) => v.id === picked) ?? current;
  const full = versions.length >= MAX_VERSIONS;

  const run = async (done: string, call: () => Promise<unknown>) => {
    try {
      await act.mutateAsync(call);
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err, "The change failed"));
    }
  };

  return (
    <>
      <ConsoleContainer
        title="Permissions defined in this policy"
        description={shown ? `Version ${shown.id}${shown.isDefault ? " (default)" : ""}` : undefined}
        actions={
          readOnly ? undefined : (
            <ConsoleButton disabled={!current || full} onClick={() => setEditing(true)}>
              Edit
            </ConsoleButton>
          )
        }
      >
        {shown ? <JsonBlock text={shown.document} label="Policy document" /> : <Skeleton className="h-40 w-full" />}
      </ConsoleContainer>
      <ConsoleContainer
        title="Versions"
        counter={query.data ? `(${versions.length})` : undefined}
        description={full && !readOnly ? `A policy has at most ${MAX_VERSIONS} versions. Delete one to edit the policy again.` : "Every edit is a new version, and becomes the default."}
      >
        {query.isError ? (
          <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the versions: {query.error.message}</p>
        ) : query.isPending ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <SimpleTable<TPolicyVersion>
            rows={versions}
            keyOf={(v) => v.id}
            empty="No versions."
            columns={[
              { header: "Version", cell: (v) => `${v.id}${v.isDefault ? " (default)" : ""}` },
              { header: "Created", cell: (v) => <span className="num">{formatDateTime(v.createdAt) ?? "-"}</span> },
              {
                header: "Actions",
                cell: (v) => (
                  <span className="flex justify-end gap-4">
                    <RowAction label={`View ${v.id}`} disabled={v.id === shown?.id} onClick={() => setPicked(v.id)}>
                      View
                    </RowAction>
                    {readOnly || v.isDefault ? null : (
                      <>
                        <RowAction label={`Set ${v.id} as default`} onClick={() => void run(`${v.id} is now the default`, () => setDefaultVersionApi(arn, v.id))}>
                          Set as default
                        </RowAction>
                        <RowAction label={`Delete ${v.id}`} onClick={() => setDeleting(v.id)}>
                          Delete
                        </RowAction>
                      </>
                    )}
                  </span>
                ),
              },
            ]}
          />
        )}
      </ConsoleContainer>
      <ConfirmDeleteDialog
        key={deleting}
        open={deleting !== null}
        title="Delete policy version"
        description={<>Deletes version {deleting}. There is no undo.</>}
        confirmText={deleting ?? ""}
        pending={act.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          await run(`Deleted ${deleting}`, () => deleteVersionApi(arn, deleting));
          setDeleting(null);
        }}
      />
      {editing && current ? (
        <PolicyEditorDialog
          title="Edit policy"
          description="Saves a new version, which becomes the default at once."
          submitLabel="Save new version"
          document={current.document}
          onSave={async ({ document }) => {
            const { id } = await create.mutateAsync(document);
            setPicked(null);
            toast.success(`Saved version ${id}`);
          }}
          onClose={() => setEditing(false)}
        />
      ) : null}
    </>
  );
}
