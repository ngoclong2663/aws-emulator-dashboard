"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { FormDialog } from "@/components/console/FormDialog";
import { ListPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { errorMessage } from "@/lib/form-errors";

import { useCatalog, useDeleteDatabase, usePutDatabase } from "../hooks/use-glue";
import { queryTableHref, s3Href } from "../lib/glue";
import { databaseSchema } from "../schemas/glue-schemas";
import type { TDatabase, TTableSummary } from "../types";
import { GlueNotice, linkClass, mono, none, ROOT, stamp, TableLink } from "./parts";

function DatabaseDialog({ onClose }: { onClose: () => void }) {
  const put = usePutDatabase();
  const f = useDialogSave(put, "Glue refused the database");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  return (
    <FormDialog
      title="Create database"
      description="A database groups tables. It holds no data itself: each table points at files in S3."
      submitLabel="Create database"
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        f.save(databaseSchema, { name, description }, { toast: (r) => `Database ${r.name} created`, then: onClose });
      }}
    >
      <Refused problem={f.problem} title="Not created" />
      <TextField id="db-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="Letters, numbers and underscores. Athena lowercases names." mono />
      <TextField id="db-description" label="Description (optional)" value={description} onChange={setDescription} issue={f.issues.description} />
    </FormDialog>
  );
}

function TablesPanel({ db }: { db: TDatabase }) {
  return (
    <section id={`db-${db.name}`} className="scroll-mt-4">
      <ConsoleContainer title={`Tables in ${db.name}`} counter={`(${db.tables.length})`} description={db.description ?? undefined}>
        <SimpleTable<TTableSummary>
          rows={db.tables}
          keyOf={(t) => t.name}
          empty="No tables. Create one with CREATE EXTERNAL TABLE in the Athena query editor, or with Terraform."
          columns={[
            { header: "Name", cell: (t) => <TableLink database={db.name} name={t.name} /> },
            { header: "Format", cell: (t) => t.format },
            { header: "Columns", numeric: true, cell: (t) => <span className="num">{t.columns.length}</span> },
            { header: "Partition keys", cell: (t) => (t.partitionKeys.length ? mono(t.partitionKeys.map((k) => k.name).join(", ")) : none) },
            {
              header: "Location",
              cell: (t) => {
                const href = s3Href(t.location);
                return t.location && href ? (
                  <Link href={href} className={`${linkClass} font-mono text-[13px] font-normal break-all`}>
                    {t.location}
                  </Link>
                ) : (
                  none
                );
              },
            },
            {
              header: "Actions",
              cell: (t) => (
                <Link href={queryTableHref(db.name, t.name)} className={linkClass} aria-label={`Query ${t.name}`}>
                  Query
                </Link>
              ),
            },
          ]}
        />
      </ConsoleContainer>
    </section>
  );
}

export function CatalogScreen() {
  const query = useCatalog();
  const remove = useDeleteDatabase();
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<TDatabase | null>(null);
  const dbs = query.data?.databases ?? [];
  return (
    <ListPage
      root={ROOT}
      title="Databases"
      count={query.data ? dbs.length : undefined}
      description="The Data Catalog says where a table's files are in S3, what format they're in and what columns they have. Athena reads it to run a query. Open a table to see its files, partitions and whether it can be queried."
      notice={<GlueNotice />}
      query={query}
      actions={
        <ConsoleButton variant="primary" onClick={() => setCreating(true)}>
          Create database
        </ConsoleButton>
      }
      after={dbs.map((db) => (
        <TablesPanel key={db.name} db={db} />
      ))}
    >
      <SimpleTable<TDatabase>
        rows={dbs}
        keyOf={(d) => d.name}
        empty="No databases. Create one here, with CREATE DATABASE in Athena, or with Terraform."
        columns={[
          {
            header: "Name",
            cell: (d) => (
              <a href={`#db-${d.name}`} className={`${linkClass} break-all`}>
                {d.name}
              </a>
            ),
          },
          { header: "Tables", numeric: true, cell: (d) => <span className="num">{d.tables.length}</span> },
          { header: "Description", cell: (d) => d.description ?? none },
          { header: "Location", cell: (d) => (d.location ? mono(d.location) : none) },
          { header: "Created", cell: (d) => stamp(d.created) },
          {
            header: "Actions",
            cell: (d) => (
              <RowAction label={`Delete database ${d.name}`} onClick={() => setDeleting(d)}>
                Delete
              </RowAction>
            ),
          },
        ]}
      />
      {creating ? <DatabaseDialog onClose={() => setCreating(false)} /> : null}
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete database ${deleting?.name ?? ""}?`}
        description={`Its ${deleting?.tables.length === 1 ? "table goes" : `${deleting?.tables.length ?? 0} tables go`} with it. The files in S3 stay.`}
        confirmText={deleting?.name ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => (open ? null : setDeleting(null))}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.name, {
            onSuccess: () => {
              toast.success(`Database ${deleting.name} deleted`);
              setDeleting(null);
            },
            onError: (e) => toast.error(errorMessage(e, "Glue refused to delete the database")),
          })
        }
      />
    </ListPage>
  );
}
