"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { useCatalog } from "@/features/glue/hooks/use-glue";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteSaved, usePutSaved, useSaved, useWorkgroups } from "../hooks/use-athena";
import { editorHref } from "../lib/athena";
import { savedSchema } from "../schemas/athena-schemas";
import type { TSavedQuery } from "../types";
import { AthenaNotice, linkClass, mono, none, ROOT, sqlLine } from "./parts";

const err = (message: string | undefined) => (message ? [{ message }] : []);

type TSaveInitial = { sql: string; database: string; workgroup: string };

/** Save a query under a name, in a workgroup. */
export function SaveDialog({ initial, onClose }: { initial: TSaveInitial; onClose: () => void }) {
  const put = usePutSaved();
  const f = useDialogSave(put, "Athena refused the saved query");
  const catalog = useCatalog();
  const workgroups = useWorkgroups();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sql, setSql] = useState(initial.sql);
  const [database, setDatabase] = useState(initial.database);
  const [workgroup, setWorkgroup] = useState(initial.workgroup || "primary");
  const dbs = (catalog.data?.databases ?? []).map((d) => ({ value: d.name, label: d.name }));
  const groups = (workgroups.data?.workgroups ?? []).map((w) => ({ value: w.name, label: w.name }));
  return (
    <FormDialog
      title="Save query"
      description="A saved query keeps the SQL and its database, so anyone with the workgroup can run it again."
      submitLabel="Save query"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(savedSchema, { name, description, sql, database, workgroup }, { toast: () => `Query ${name.trim()} saved`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      <TextField id="saved-name" label="Name" value={name} onChange={setName} issue={f.issues.name} />
      <TextField id="saved-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
      <Field data-invalid={Boolean(f.issues.database)}>
        <FieldLabel>Database</FieldLabel>
        {dbs.length ? <ConsoleSelect label="Database" value={database} onChange={setDatabase} options={dbs} /> : <p className="text-sm">No databases yet.</p>}
        <FieldError errors={err(f.issues.database)} />
      </Field>
      <Field>
        <FieldLabel>Workgroup</FieldLabel>
        <ConsoleSelect label="Workgroup" value={workgroup} onChange={setWorkgroup} options={groups.length ? groups : [{ value: "primary", label: "primary" }]} />
      </Field>
      <Field data-invalid={Boolean(f.issues.sql)}>
        <FieldLabel htmlFor="saved-sql">SQL</FieldLabel>
        <Textarea id="saved-sql" rows={6} spellCheck={false} className="border-control font-mono text-[13px]" value={sql} onChange={(e) => setSql(e.target.value)} />
        <FieldDescription>Saved as written: it isn&apos;t checked until it runs.</FieldDescription>
        <FieldError errors={err(f.issues.sql)} />
      </Field>
    </FormDialog>
  );
}

export function SavedScreen() {
  const query = useSaved();
  const remove = useDeleteSaved();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<TSavedQuery | null>(null);
  const rows = query.data?.queries ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Saved queries"
      count={query.data ? rows.length : undefined}
      description="Queries kept under a name in a workgroup (named queries). Open one to run it in the editor."
      notice={<AthenaNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Save query
        </ConsoleButton>
      }
    >
      <SimpleTable<TSavedQuery>
        rows={rows}
        keyOf={(q) => q.id}
        empty="No saved queries. Save one from the editor."
        columns={[
          {
            header: "Name",
            cell: (q) => (
              <Link href={editorHref(q.sql, q.database, q.workgroup)} className={`${linkClass} break-all`}>
                {q.name}
              </Link>
            ),
          },
          { header: "Description", cell: (q) => q.description ?? none },
          { header: "Database", cell: (q) => q.database },
          { header: "Workgroup", cell: (q) => q.workgroup },
          { header: "SQL", cell: (q) => mono(sqlLine(q.sql, 70)) },
          {
            header: "Actions",
            cell: (q) => (
              <RowAction label={`Delete saved query ${q.name}`} onClick={() => setDeleting(q)}>
                Delete
              </RowAction>
            ),
          },
        ]}
      />
      {creating ? <SaveDialog initial={{ sql: "", database: "", workgroup: "primary" }} onClose={() => setCreating(false)} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete saved query ${deleting?.name ?? ""}?`}
        description="Only the saved SQL goes. Past runs stay in Recent queries."
        confirmText={deleting?.name ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => (open ? null : setDeleting(null))}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(`Saved query ${deleting.name} deleted`);
              setDeleting(null);
            },
            onError: (e) => toast.error(errorMessage(e, "Athena refused to delete the saved query")),
          })
        }
      />
    </ListPage>
  );
}
