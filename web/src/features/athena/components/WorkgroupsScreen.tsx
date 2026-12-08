"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { FormDialog } from "@/components/console/FormDialog";
import { ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { s3Href } from "@/features/glue/lib/glue";
import { errorMessage } from "@/lib/form-errors";

import { useCleanup, useDeleteWorkgroup, usePutWorkgroup, useWorkgroups } from "../hooks/use-athena";
import { bytesText } from "../lib/athena";
import { workgroupSchema } from "../schemas/athena-schemas";
import type { TWorkgroup } from "../types";
import { AthenaNotice, linkClass, none, ROOT, Toggle } from "./parts";

/** A number field's text as a number, or as typed when it isn't one (the schema says why). */
const numberOf = (text: string) => (text.trim() === "" ? 0 : Number.isNaN(Number(text)) ? text : Number(text));

function WorkgroupDialog({ workgroup, onClose }: { workgroup: TWorkgroup | null; onClose: () => void }) {
  const put = usePutWorkgroup();
  const f = useDialogSave(put, "Athena refused the workgroup");
  const [name, setName] = useState(workgroup?.name ?? "");
  const [description, setDescription] = useState(workgroup?.description ?? "");
  const [outputLocation, setOutputLocation] = useState(workgroup?.outputLocation ?? "");
  const [enforce, setEnforce] = useState(workgroup?.enforce ?? false);
  const [cutoff, setCutoff] = useState(workgroup?.cutoff ? String(Math.round(workgroup.cutoff / 1024 / 1024)) : "");
  return (
    <FormDialog
      title={workgroup ? `Edit ${workgroup.name}` : "Create workgroup"}
      description="A workgroup says where its queries' results go and how much one query may scan."
      submitLabel={workgroup ? "Save" : "Create workgroup"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(
          workgroupSchema,
          { name, description, outputLocation, enforce, cutoffMb: numberOf(cutoff), update: Boolean(workgroup) },
          { toast: (r) => (workgroup ? `Workgroup ${r.name} saved` : `Workgroup ${r.name} created`), then: onClose },
        );
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      {workgroup ? null : <TextField id="wg-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="Letters, numbers, periods, underscores and dashes. It can't change later." />}
      <TextField id="wg-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
      <TextField
        id="wg-output"
        label="Query result location"
        value={outputLocation}
        onChange={setOutputLocation}
        issue={f.issues.outputLocation}
        placeholder="s3://my-bucket/athena-results/"
        hint="An S3 folder. Without one, every query must name its own. Each query writes 1 or 2 files there, which count against the emulator's 1,000 objects per bucket."
        mono
      />
      <Toggle checked={enforce} onChange={setEnforce} label="Override client-side settings" hint="Queries always write to this location, whatever they ask for." />
      <TextField
        id="wg-cutoff"
        label="Data scanned limit per query, in MB (optional)"
        value={cutoff}
        onChange={setCutoff}
        issue={f.issues.cutoffMb}
        hint="Athena cancels a query that scans more. At least 10 MB; empty for no limit."
        numeric
      />
    </FormDialog>
  );
}

export function WorkgroupsScreen() {
  const query = useWorkgroups();
  const remove = useDeleteWorkgroup();
  const cleanup = useCleanup();
  const [dialog, setDialog] = useState<{ kind: "create" | "edit" | "delete"; workgroup: TWorkgroup | null } | null>(null);
  const rows = query.data?.workgroups ?? [];
  const deleting = dialog?.kind === "delete" ? dialog.workgroup : null;
  return (
    <ListPage
      root={ROOT}
      title="Workgroups"
      count={query.data ? rows.length : undefined}
      description="Where each workgroup's query results go, whether its queries may choose otherwise, and how much one query may scan. Old result files fill the bucket: clean them up here."
      notice={<AthenaNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setDialog({ kind: "create", workgroup: null })}>
          Create workgroup
        </ConsoleButton>
      }
    >
      <SimpleTable<TWorkgroup>
        rows={rows}
        keyOf={(w) => w.name}
        empty="No workgroups."
        columns={[
          { header: "Name", cell: (w) => <span className="font-bold break-all">{w.name}</span> },
          {
            header: "Query result location",
            cell: (w) => {
              const href = s3Href(w.outputLocation);
              return w.outputLocation && href ? (
                <Link href={href} className={`${linkClass} font-mono text-[13px] font-normal break-all`}>
                  {w.outputLocation}
                </Link>
              ) : (
                <span className="text-sm">None: each query must name one</span>
              );
            },
          },
          { header: "Override", cell: (w) => (w.enforce ? "Yes" : "No") },
          { header: "Scan limit", numeric: true, cell: (w) => (w.cutoff ? bytesText(w.cutoff) : none) },
          {
            header: "Result files",
            numeric: true,
            cell: (w) => (w.resultFiles === null ? none : <span title={`${w.bucketObjects ?? 0} of 1,000 objects in the bucket`}>{w.resultFiles.toLocaleString("en-US")}</span>),
          },
          { header: "Objects in bucket", numeric: true, cell: (w) => (w.bucketObjects === null ? none : `${w.bucketObjects.toLocaleString("en-US")} of 1,000`) },
          {
            header: "Actions",
            cell: (w) => (
              <span className="flex flex-wrap gap-3">
                <RowAction label={`Edit workgroup ${w.name}`} onClick={() => setDialog({ kind: "edit", workgroup: w })}>
                  Edit
                </RowAction>
                {w.resultFiles ? (
                  <RowAction
                    label={`Delete the result files of ${w.name}`}
                    disabled={cleanup.isPending}
                    onClick={() =>
                      cleanup.mutate(w.name, {
                        onSuccess: (r) => toast.success(`${r.deleted.toLocaleString("en-US")} result ${r.deleted === 1 ? "file" : "files"} deleted`),
                        onError: (e) => toast.error(errorMessage(e, "Couldn't delete the result files")),
                      })
                    }
                  >
                    Clean up results
                  </RowAction>
                ) : null}
                {w.name === "primary" ? null : (
                  <RowAction label={`Delete workgroup ${w.name}`} onClick={() => setDialog({ kind: "delete", workgroup: w })}>
                    Delete
                  </RowAction>
                )}
              </span>
            ),
          },
        ]}
      />
      {dialog?.kind === "create" || dialog?.kind === "edit" ? <WorkgroupDialog workgroup={dialog.workgroup} onClose={() => setDialog(null)} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete workgroup ${deleting?.name ?? ""}?`}
        description="Its saved queries and query history go with it. Result files stay in S3."
        confirmText={deleting?.name ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => (open ? null : setDialog(null))}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.name, {
            onSuccess: () => {
              toast.success(`Workgroup ${deleting.name} deleted`);
              setDialog(null);
            },
            onError: (e) => toast.error(errorMessage(e, "Athena refused to delete the workgroup")),
          })
        }
      />
    </ListPage>
  );
}
