"use client";

import { useState } from "react";
import Link from "next/link";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useCatalog } from "@/features/glue/hooks/use-glue";
import { tableHref } from "@/features/glue/lib/glue";
import type { TTableSummary } from "@/features/glue/types";
import { errorField, errorMessage } from "@/lib/form-errors";

import { useRunQuery, useWorkgroups } from "../hooks/use-athena";
import { WORKGROUPS_HREF } from "../lib/athena";
import { querySchema } from "../schemas/athena-schemas";
import { AthenaNotice, linkClass, none } from "./parts";
import { QueryResult } from "./QueryResult";
import { SaveDialog } from "./SavedScreen";

const err = (message: string | undefined) => (message ? [{ message }] : []);

function TablesSide({ database, onPick }: { database: string; onPick: (t: TTableSummary) => void }) {
  const catalog = useCatalog();
  const db = catalog.data?.databases.find((d) => d.name === database);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ConsoleContainer title="Tables" counter={db ? `(${db.tables.length})` : undefined} description={database ? `In ${database}.` : "Pick a database."}>
      {catalog.isPending ? (
        <p className="text-sm">Loading…</p>
      ) : !db || !db.tables.length ? (
        <p className="text-sm">No tables. CREATE EXTERNAL TABLE makes one over files in S3.</p>
      ) : (
        <ul aria-label="Tables" className="flex flex-col gap-2 text-sm">
          {db.tables.map((t) => (
            <li key={t.name} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-2">
                <button type="button" className={`${linkClass} text-left break-all`} aria-expanded={open === t.name} onClick={() => setOpen(open === t.name ? null : t.name)}>
                  {t.name}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">{t.format}</span>
              </div>
              {open === t.name ? (
                <div className="flex flex-col gap-1 border-l-2 border-border pl-2">
                  <ul aria-label={`Columns of ${t.name}`} className="font-mono text-[12px] leading-5">
                    {t.columns.map((c) => (
                      <li key={c.name}>
                        {c.name} <span className="text-muted-foreground">{c.type}</span>
                      </li>
                    ))}
                    {t.partitionKeys.map((c) => (
                      <li key={`p-${c.name}`}>
                        {c.name} <span className="text-muted-foreground">{c.type} (partition)</span>
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-3">
                    <button type="button" className={linkClass} onClick={() => onPick(t)}>
                      Preview
                    </button>
                    <Link href={tableHref(t.database, t.name)} className={linkClass}>
                      Details
                    </Link>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </ConsoleContainer>
  );
}

type EditorProps = { sql: string; database: string; workgroup: string };

export function EditorScreen({ sql: firstSql, database: firstDatabase, workgroup: firstWorkgroup }: EditorProps) {
  const catalog = useCatalog();
  const workgroups = useWorkgroups();
  const run = useRunQuery();
  const [sql, setSql] = useState(firstSql);
  const [chosenDb, setDatabase] = useState(firstDatabase);
  const [chosenGroup, setWorkgroup] = useState(firstWorkgroup);
  const [outputLocation, setOutputLocation] = useState("");
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const groups = workgroups.data?.workgroups ?? [];
  const dbs = catalog.data?.databases ?? [];
  // Until one is picked: the first workgroup that has somewhere to put results.
  const workgroup = chosenGroup || groups.find((g) => g.outputLocation)?.name || "primary";
  const database = chosenDb || dbs.find((d) => d.tables.length)?.name || dbs[0]?.name || "";
  const group = groups.find((g) => g.name === workgroup);
  const needsLocation = Boolean(group && !group.outputLocation);
  const submit = () => {
    const parsed = querySchema.safeParse({ sql, database, workgroup, outputLocation: needsLocation ? outputLocation : "" });
    if (!parsed.success) {
      setIssues(Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])));
      return;
    }
    setIssues({});
    setProblem(null);
    run.mutate(parsed.data, {
      onSuccess: (r) => setLastId(r.id),
      onError: (e) => {
        const field = errorField(e);
        if (field) setIssues({ [field]: errorMessage(e, "Athena refused the query") });
        else setProblem(errorMessage(e, "Athena refused the query"));
      },
    });
  };
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[{ label: "Athena", href: "/athena" }, { label: "Query editor" }]} />
      <AthenaNotice />
      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-5">
          <ConsoleContainer level={1} title="Query editor" description="Athena SQL over the tables in the Data Catalog. Each query writes its result to S3 as CSV.">
            <form
              noValidate
              className="flex flex-col gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                submit();
              }}
            >
              <Refused problem={problem} title="Athena refused the query" />
              <Field data-invalid={Boolean(issues.sql)}>
                <FieldLabel htmlFor="athena-sql">Query</FieldLabel>
                <Textarea
                  id="athena-sql"
                  rows={9}
                  spellCheck={false}
                  placeholder={`SELECT region, sum(amount) AS total\nFROM sales\nGROUP BY region;`}
                  className="border-control font-mono text-[13px]"
                  value={sql}
                  onChange={(e) => setSql(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey)) return;
                    e.preventDefault();
                    submit();
                  }}
                />
                <FieldDescription>Names without a database are looked up in {database || "the database you pick"}. ⌘ or Ctrl + Enter runs it.</FieldDescription>
                <FieldError errors={err(issues.sql)} />
              </Field>
              {needsLocation ? (
                <TextField
                  id="athena-output"
                  label="Query result location"
                  value={outputLocation}
                  onChange={setOutputLocation}
                  issue={issues.outputLocation}
                  placeholder="s3://my-bucket/athena-results/"
                  hint={`Workgroup ${workgroup} has none, and Athena refuses a query with nowhere to write. Or set one on the workgroup.`}
                  mono
                />
              ) : null}
              <div className="flex flex-wrap gap-2">
                <ConsoleButton type="submit" variant="primary" disabled={run.isPending}>
                  {run.isPending ? "Running…" : "Run"}
                </ConsoleButton>
                <ConsoleButton type="button" onClick={() => setSaving(true)}>
                  Save
                </ConsoleButton>
                <ConsoleButton type="button" onClick={() => setSql("")}>
                  Clear
                </ConsoleButton>
              </div>
            </form>
          </ConsoleContainer>
          {lastId ? <QueryResult key={lastId} id={lastId} /> : null}
        </div>
        <div className="flex flex-col gap-5 lg:order-first">
          <ConsoleContainer title="Data">
            <div className="flex flex-col gap-3">
              <Field>
                <FieldLabel>Database</FieldLabel>
                {dbs.length ? (
                  <ConsoleSelect label="Database" value={database} onChange={setDatabase} options={dbs.map((d) => ({ value: d.name, label: d.name }))} />
                ) : (
                  <p className="text-sm">{catalog.isPending ? "Loading…" : "No databases: CREATE DATABASE makes one."}</p>
                )}
              </Field>
              <Field>
                <FieldLabel>Workgroup</FieldLabel>
                {groups.length ? (
                  <ConsoleSelect label="Workgroup" value={workgroup} onChange={setWorkgroup} options={groups.map((g) => ({ value: g.name, label: g.name }))} />
                ) : (
                  <p className="text-sm">{workgroups.isPending ? "Loading…" : none}</p>
                )}
                <FieldDescription>
                  {group?.outputLocation ? `Results go to ${group.outputLocation}${group.enforce ? " (enforced)" : ""}.` : "This workgroup has no output location."}{" "}
                  <Link href={WORKGROUPS_HREF} className={linkClass}>
                    Workgroups
                  </Link>
                </FieldDescription>
              </Field>
            </div>
          </ConsoleContainer>
          <TablesSide database={database} onPick={(t) => setSql(`SELECT * FROM "${t.database}"."${t.name}" LIMIT 10;`)} />
        </div>
      </div>
      {saving ? <SaveDialog initial={{ sql, database, workgroup }} onClose={() => setSaving(false)} /> : null}
    </PageContent>
  );
}
