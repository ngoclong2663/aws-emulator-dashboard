"use client";

import { useState } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { SimpleTable } from "@/components/console/SimpleTable";
import { PageContent } from "@/components/app-shell/AppShell";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { useInsights, useLogGroups } from "../hooks/use-cloudwatch";
import { rangeText } from "../lib/cloudwatch";
import { RANGES } from "../schemas/cloudwatch-schemas";
import { CloudWatchNotice, ROOT } from "./parts";

const MAX_GROUPS = 10;

const SAMPLES = [
  { label: "Latest lines", query: "fields @timestamp, @message\n| sort @timestamp desc\n| limit 50" },
  { label: "Errors", query: "fields @timestamp, @message, @logStream\n| filter @message like /ERROR/\n| sort @timestamp desc\n| limit 50" },
  { label: "Lines per minute", query: "stats count(*) as lines by bin(1m)" },
];

function Groups({ picked, onChange }: { picked: string[]; onChange: (next: string[]) => void }) {
  const groups = useLogGroups();
  const all = groups.data?.groups ?? [];
  if (groups.isPending) return <p className="text-counter">Loading log groups…</p>;
  if (!all.length) return <p className="text-counter">No log groups yet.</p>;
  return (
    <ul className="-m-1 flex max-h-48 flex-col gap-1.5 overflow-y-auto p-1">
      {all.map((g) => {
        const on = picked.includes(g.name);
        return (
          <li key={g.name}>
            <label className="flex items-center gap-2 break-all">
              <Checkbox checked={on} disabled={!on && picked.length >= MAX_GROUPS} onCheckedChange={(next) => onChange(next ? [...picked, g.name] : picked.filter((n) => n !== g.name))} />
              {g.name}
            </label>
          </li>
        );
      })}
    </ul>
  );
}

export function InsightsScreen() {
  const run = useInsights();
  const [groups, setGroups] = useState<string[]>([]);
  const [query, setQuery] = useState(SAMPLES[0].query);
  const [minutes, setMinutes] = useState(60);
  const [tried, setTried] = useState(false);
  const r = run.data;
  const timeout = run.error instanceof ApiClientError && run.error.code === "QUERY_TIMEOUT" ? String(run.error.details?.queryId ?? "") : null;
  const noGroup = tried && !groups.length;
  const noQuery = tried && !query.trim();
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[ROOT, { label: "Logs Insights" }]} />
      <CloudWatchNotice />
      <ConsoleContainer level={1} title="Logs Insights" description="A query language over log groups: filter, parse, count and sort lines. Billed by the data scanned on AWS.">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setTried(true);
            if (groups.length && query.trim()) run.mutate({ groups, query, minutes });
          }}
        >
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Field data-invalid={noGroup}>
              <FieldLabel>Log groups</FieldLabel>
              <Groups picked={groups} onChange={setGroups} />
              <FieldDescription>Up to {MAX_GROUPS}.</FieldDescription>
              <FieldError errors={noGroup ? [{ message: "Choose a log group" }] : []} />
            </Field>
            <Field data-invalid={noQuery || Boolean(run.error && !timeout)}>
              <FieldLabel htmlFor="insights-query">Query</FieldLabel>
              <Textarea id="insights-query" spellCheck={false} className="h-32 resize-y rounded-lg border-control font-mono text-[13px] leading-5" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-counter">Examples:</span>
                {SAMPLES.map((s) => (
                  <button key={s.label} type="button" className="font-bold text-link hover:underline" onClick={() => setQuery(s.query)}>
                    {s.label}
                  </button>
                ))}
              </div>
              <FieldError errors={noQuery ? [{ message: "Enter a query" }] : []} />
            </Field>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field className="sm:w-36">
              <FieldLabel>Time range</FieldLabel>
              <ConsoleSelect label="Time range" value={String(minutes)} onChange={(v) => setMinutes(Number(v))} options={RANGES.map((m) => ({ value: String(m), label: rangeText(m) }))} />
            </Field>
            <ConsoleButton type="submit" variant="primary" disabled={run.isPending}>
              {run.isPending ? "Running…" : "Run query"}
            </ConsoleButton>
          </div>
          {timeout !== null ? (
            <ConsoleAlert type="info" title="The query is still running">
              It didn&apos;t finish within a few seconds. Run it again, or with a shorter time range. Query ID {timeout}.
            </ConsoleAlert>
          ) : run.error ? (
            <ConsoleAlert type="error" title="The query was refused">
              {errorMessage(run.error, "CloudWatch Logs refused the query")}
            </ConsoleAlert>
          ) : null}
        </form>
      </ConsoleContainer>
      {r ? (
        <ConsoleContainer
          title="Results"
          counter={`(${r.rows.length})`}
          description={r.matched === null ? undefined : `${pluralize(r.matched, "line")} matched out of ${pluralize(r.scanned ?? 0, "line")} scanned.`}
        >
          <SimpleTable<{ i: number; cells: string[] }>
            rows={r.rows.map((cells, i) => ({ i, cells }))}
            keyOf={(row) => String(row.i)}
            empty="No results in this range."
            columns={r.fields.map((f, c) => ({ header: f, cell: (row: { cells: string[] }) => <span className={f === "@message" ? "font-mono text-[13px] break-all whitespace-pre-wrap" : "num break-all"}>{row.cells[c]}</span> }))}
          />
        </ConsoleContainer>
      ) : null}
    </PageContent>
  );
}
