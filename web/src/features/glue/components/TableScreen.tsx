"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { useLoadPartitions } from "@/features/athena/hooks/use-athena";
import { queryHref } from "@/features/athena/lib/athena";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { errorMessage } from "@/lib/form-errors";

import { useDeleteTable, useTable } from "../hooks/use-glue";
import { CATALOG_HREF, queryTableHref, s3Href } from "../lib/glue";
import type { TColumn, TPartition, TTable, TTableFile } from "../types";
import { CheckList, GlueNotice, linkClass, mono, none, ROOT, stamp } from "./parts";

const sizeText = (n: number) => (n < 1024 ? `${n.toLocaleString("en-US")} bytes` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

function VerdictPanel({ table }: { table: TTable }) {
  const load = useLoadPartitions();
  const [lastLoad, setLastLoad] = useState<string | null>(null);
  return (
    <ConsoleContainer
      title="Can it be queried?"
      description="Read from the table's definition and the files under its location."
      actions={
        table.partitionKeys.length ? (
          <ConsoleButton
            disabled={load.isPending}
            onClick={() =>
              load.mutate(
                { database: table.database, table: table.name, workgroup: "primary" },
                {
                  onSuccess: (r) => {
                    setLastLoad(r.id);
                    if (r.state === "SUCCEEDED") toast.success(`Partitions of ${table.name} loaded`);
                    else toast.error(`MSCK REPAIR TABLE ended ${r.state.toLowerCase()}`);
                  },
                  onError: (e) => toast.error(errorMessage(e, "Athena refused to load the partitions")),
                },
              )
            }
          >
            {load.isPending ? "Loading partitions…" : "Load partitions"}
          </ConsoleButton>
        ) : null
      }
    >
      <div className="flex flex-col gap-3">
        <p aria-label="Verdict" className="max-w-[75ch] font-bold">
          {table.verdict}
        </p>
        <CheckList checks={table.checks} label="Checks for this table" />
        {lastLoad ? (
          <p className="text-sm">
            Ran MSCK REPAIR TABLE:{" "}
            <Link href={queryHref(lastLoad)} className={linkClass}>
              see the query
            </Link>
            .
          </p>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function ColumnsPanel({ table }: { table: TTable }) {
  const rows = [...table.columns.map((c) => ({ ...c, partition: false })), ...table.partitionKeys.map((c) => ({ ...c, partition: true }))];
  return (
    <ConsoleContainer title="Columns" counter={`(${rows.length})`}>
      <SimpleTable<TColumn & { partition: boolean }>
        rows={rows}
        keyOf={(c) => `${c.partition}-${c.name}`}
        empty="No columns."
        columns={[
          { header: "Name", cell: (c) => mono(c.name) },
          { header: "Type", cell: (c) => mono(c.type) },
          { header: "Partition key", cell: (c) => (c.partition ? "Yes" : none) },
          { header: "Comment", cell: (c) => c.comment ?? none },
        ]}
      />
    </ConsoleContainer>
  );
}

function PartitionsPanel({ table }: { table: TTable }) {
  return (
    <ConsoleContainer
      title="Partitions"
      counter={`(${table.partitions.length})`}
      description={`Folders under the location, one per value of ${table.partitionKeys.map((k) => k.name).join(", ")}. A query that filters on the key reads only the matching folders.`}
    >
      <div className="flex flex-col gap-3">
        <SimpleTable<TPartition>
          rows={table.partitions}
          keyOf={(p) => p.values.join("/")}
          empty="No partitions loaded. Choose Load partitions to add the folders under the location."
          columns={[
            { header: "Values", cell: (p) => mono(p.values.join(", ")) },
            { header: "Location", cell: (p) => (p.location ? mono(p.location) : none) },
            { header: "Added", cell: (p) => stamp(p.created) },
          ]}
        />
        {table.unloaded.length ? (
          <p className="text-sm">
            Not loaded: <span className="font-mono text-[13px] break-all">{table.unloaded.join(", ")}</span>
          </p>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

function FilesPanel({ table }: { table: TTable }) {
  const href = s3Href(table.location);
  return (
    <ConsoleContainer
      title="Files"
      counter={`(${table.fileCount.toLocaleString("en-US")})`}
      description={
        <>
          {`${sizeText(table.totalBytes)} in all${table.fileCount > table.files.length ? `; the newest ${table.files.length} shown` : ""}. `}
          {href ? (
            <Link href={href} className={linkClass}>
              Open the bucket
            </Link>
          ) : null}
        </>
      }
    >
      <SimpleTable<TTableFile>
        rows={table.files}
        keyOf={(f) => f.key}
        empty={table.location ? "No files under the location." : "The table has no location."}
        columns={[
          { header: "Key", cell: (f) => mono(f.key) },
          { header: "Size", numeric: true, cell: (f) => sizeText(f.size) },
          { header: "Last modified", cell: (f) => stamp(f.modified) },
        ]}
      />
    </ConsoleContainer>
  );
}

function DetailsPanel({ table }: { table: TTable }) {
  const href = s3Href(table.location);
  return (
    <ConsoleContainer title="Details">
      <KeyValueGrid
        items={[
          { label: "Database", value: table.database },
          { label: "Type", value: mono(table.type) },
          { label: "Format", value: table.format },
          {
            label: "Location",
            value:
              table.location && href ? (
                <Link href={href} className={`${linkClass} font-mono text-[13px] font-normal break-all`}>
                  {table.location}
                </Link>
              ) : (
                none
              ),
          },
          { label: "SerDe", value: table.serde ? mono(table.serde) : none },
          { label: "Input format", value: table.inputFormat ? mono(table.inputFormat) : none },
          { label: "Compressed", value: table.compressed ? "Yes" : "No" },
          { label: "Objects in the bucket", value: table.bucketObjects === null ? none : <span className="num">{table.bucketObjects.toLocaleString("en-US")} of 1,000</span> },
          { label: "Created", value: stamp(table.created) },
        ]}
      />
    </ConsoleContainer>
  );
}

export function TableScreen({ database, name }: { database: string; name: string }) {
  const router = useRouter();
  const query = useTable(database, name);
  const remove = useDeleteTable();
  const [deleting, setDeleting] = useState(false);
  const t = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Databases"
      sectionHref={CATALOG_HREF}
      name={t ? `${t.database}.${t.name}` : `${database}.${name}`}
      noun="table"
      missingCode="TABLE_NOT_FOUND"
      notice={<GlueNotice />}
      query={query}
      actions={
        t ? (
          <>
            <ConsoleButton onClick={() => setDeleting(true)}>Delete</ConsoleButton>
            <ConsoleButton variant="primary" onClick={() => router.push(queryTableHref(t.database, t.name))}>
              Query table
            </ConsoleButton>
          </>
        ) : null
      }
    >
      {t ? (
        <>
          <VerdictPanel table={t} />
          <ColumnsPanel table={t} />
          {t.partitionKeys.length ? <PartitionsPanel table={t} /> : null}
          {t.format === "View" ? null : <FilesPanel table={t} />}
          <DetailsPanel table={t} />
          <PairsPanel title="Table properties" pairs={t.parameters} empty="No properties." />
          <ConsoleContainer title="DDL" description="The statement that makes this table again, as SHOW CREATE TABLE would give it.">
            <JsonBlock text={t.ddl} label="DDL" />
          </ConsoleContainer>
          <ConfirmDeleteDialog
            open={deleting}
            title={`Delete table ${t.name}?`}
            description="Only the definition goes: the files in S3 stay, and a new table can read them again."
            confirmText={t.name}
            pending={remove.isPending}
            onOpenChange={setDeleting}
            onConfirm={() =>
              remove.mutate(
                { database: t.database, name: t.name },
                {
                  onSuccess: () => {
                    toast.success(`Table ${t.name} deleted`);
                    router.push(CATALOG_HREF);
                  },
                  onError: (e) => toast.error(errorMessage(e, "Glue refused to delete the table")),
                },
              )
            }
          />
        </>
      ) : null}
    </DetailPage>
  );
}
