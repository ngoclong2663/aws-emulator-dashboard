"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage } from "@/components/console/ResourcePages";
import { RowAction, SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";
import { pluralize } from "@/lib/format";

import { useDeleteMetricFilter, useLogEvents, useLogGroup, useSearchLogs } from "../hooks/use-cloudwatch";
import { rangeText, retentionText } from "../lib/cloudwatch";
import { RANGES } from "../schemas/cloudwatch-schemas";
import type { TLogGroupDetails, TLogStream, TMetricFilter, TSubscriptionFilter } from "../types";
import { LogEvents } from "./LogEvents";
import { MetricFilterDialog } from "./MetricFilterDialog";
import { CloudWatchNotice, none, ROOT, stamp } from "./parts";
import { RetentionDialog } from "./RetentionDialog";

function SearchPanel({ group, onFilter }: { group: string; onFilter: (pattern: string) => void }) {
  const search = useSearchLogs();
  const [pattern, setPattern] = useState("");
  const [minutes, setMinutes] = useState(60);
  const r = search.data;
  return (
    <ConsoleContainer title="Search log group" description="A filter pattern over every stream: words such as ERROR, ?ERROR ?WARN for either, or { $.latency > 500 } for JSON lines.">
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          search.mutate({ group, pattern, minutes });
        }}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
          <Field className="lg:max-w-xl">
            <FieldLabel htmlFor="search-pattern">Filter pattern</FieldLabel>
            <Input id="search-pattern" autoComplete="off" spellCheck={false} className="font-mono text-[13px]" placeholder="ERROR" value={pattern} onChange={(e) => setPattern(e.target.value)} />
            <FieldDescription>Empty shows every line.</FieldDescription>
          </Field>
          <Field className="lg:w-36">
            <FieldLabel>Time range</FieldLabel>
            <ConsoleSelect label="Time range" value={String(minutes)} onChange={(v) => setMinutes(Number(v))} options={RANGES.map((m) => ({ value: String(m), label: rangeText(m) }))} />
          </Field>
          <div className="flex gap-2 lg:pt-6">
            <ConsoleButton type="submit" variant="primary" disabled={search.isPending}>
              {search.isPending ? "Searching…" : "Search"}
            </ConsoleButton>
            <ConsoleButton onClick={() => onFilter(pattern)} disabled={!pattern.trim()}>
              Create metric filter
            </ConsoleButton>
          </div>
        </div>
        {search.error ? (
          <ConsoleAlert type="error" title="The pattern was refused">
            {errorMessage(search.error, "CloudWatch Logs refused the search")}
          </ConsoleAlert>
        ) : null}
        {r ? (
          <div className="flex flex-col gap-2" aria-live="polite">
            <p className="font-bold">{r.matched ? `${pluralize(r.matched, "matching line")}${r.truncated ? ", newest 200 shown" : ""}` : "No line matches in this range."}</p>
            <LogEvents events={r.events} label="Matching lines" showStream />
          </div>
        ) : null}
      </form>
    </ConsoleContainer>
  );
}

function FiltersPanel({ g, onCreate }: { g: TLogGroupDetails; onCreate: () => void }) {
  const remove = useDeleteMetricFilter(g.name);
  const [deleting, setDeleting] = useState<string | null>(null);
  return (
    <ConsoleContainer title={`Metric filters (${g.metricFilterList.length})`} description="Each matching line publishes a value to a metric, which an alarm can watch." actions={<ConsoleButton onClick={onCreate}>Create metric filter</ConsoleButton>}>
      <SimpleTable<TMetricFilter>
        rows={g.metricFilterList}
        keyOf={(f) => f.name}
        empty="No metric filters."
        columns={[
          { header: "Name", cell: (f) => <span className="font-bold break-all">{f.name}</span> },
          { header: "Pattern", cell: (f) => (f.pattern ? <span className="font-mono text-[13px] break-all">{f.pattern}</span> : "Every line") },
          { header: "Metric", cell: (f) => <span className="break-all">{`${f.namespace} / ${f.metricName}`}</span> },
          { header: "Value", cell: (f) => <span className="font-mono text-[13px]">{f.value}</span> },
          { header: "Default", numeric: true, cell: (f) => (f.defaultValue === null ? "-" : f.defaultValue) },
          { header: "Actions", cell: (f) => <RowAction label={`Delete ${f.name}`} onClick={() => setDeleting(f.name)}>Delete</RowAction> },
        ]}
      />
      <ConfirmDeleteDialog
        open={deleting !== null}
        title={`Delete metric filter ${deleting ?? ""}?`}
        description="Lines stop counting; the metric's past datapoints stay."
        confirmText={deleting ?? ""}
        pending={remove.isPending}
        onOpenChange={(open) => !open && setDeleting(null)}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting, {
            onSuccess: () => {
              toast.success(`Metric filter ${deleting} deleted`);
              setDeleting(null);
            },
            onError: (err) => toast.error(errorMessage(err, "CloudWatch Logs refused to delete the filter")),
          })
        }
      />
    </ConsoleContainer>
  );
}

function SubscriptionsPanel({ filters }: { filters: TSubscriptionFilter[] }) {
  if (!filters.length) return null;
  return (
    <ConsoleContainer title={`Subscription filters (${filters.length})`} description="On AWS, matching lines stream to Kinesis, Firehose or Lambda. The emulator accepts them but delivers nothing.">
      <SimpleTable<TSubscriptionFilter>
        rows={filters}
        keyOf={(f) => f.name}
        empty="None."
        columns={[
          { header: "Name", cell: (f) => <span className="font-bold break-all">{f.name}</span> },
          { header: "Pattern", cell: (f) => (f.pattern ? <span className="font-mono text-[13px] break-all">{f.pattern}</span> : "Every line") },
          { header: "Destination", cell: (f) => <span className="break-all">{f.destination}</span> },
        ]}
      />
    </ConsoleContainer>
  );
}

function StreamsPanel({ g }: { g: TLogGroupDetails }) {
  const [stream, setStream] = useState<string | null>(null);
  const events = useLogEvents(g.name, stream ?? "");
  return (
    <ConsoleContainer title={`Log streams (${g.streams.length})`} description="One stream per writer, such as one per Lambda instance. The 50 with the latest lines.">
      <div className="flex flex-col gap-4">
        <SimpleTable<TLogStream>
          rows={g.streams}
          keyOf={(s) => s.name}
          empty="No streams: nothing has written to this group."
          columns={[
            { header: "Stream", cell: (s) => <span className="font-mono text-[13px] break-all">{s.name}</span> },
            { header: "Last line", cell: (s) => stamp(s.lastEventAt) },
            { header: "First line", cell: (s) => stamp(s.firstEventAt) },
            {
              header: "Actions",
              cell: (s) => (
                <RowAction label={`Show lines of ${s.name}`} disabled={s.name === stream} onClick={() => setStream(s.name)}>
                  {s.name === stream ? "Shown below" : "Show lines"}
                </RowAction>
              ),
            },
          ]}
        />
        {stream ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold break-all">Latest lines of {stream}</h3>
              <ConsoleButton onClick={() => events.refetch()} disabled={events.isFetching}>
                {events.isFetching ? "Loading…" : "Reload"}
              </ConsoleButton>
            </div>
            {events.error ? <p className="text-negative">{errorMessage(events.error, "The lines couldn't be read")}</p> : null}
            {events.data && !events.data.events.length ? <p className="text-counter">No lines.</p> : null}
            <LogEvents events={events.data?.events ?? []} label={`Lines of ${stream}`} />
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

export function LogGroupScreen({ name }: { name: string }) {
  const query = useLogGroup(name);
  const [dialog, setDialog] = useState<{ kind: "retention" } | { kind: "filter"; pattern: string } | null>(null);
  const g = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Log groups"
      sectionHref="/cloudwatch/log-groups"
      name={name || "Log group"}
      noun="log group"
      missingCode="LOG_GROUP_NOT_FOUND"
      notice={<CloudWatchNotice />}
      query={query}
      actions={g ? <ConsoleButton onClick={() => setDialog({ kind: "retention" })}>Edit retention</ConsoleButton> : null}
    >
      {g ? (
        <>
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Retention", value: retentionText(g.retentionDays) },
                { label: "Metric filters", value: g.metricFilters },
                { label: "Encryption", value: g.kmsKeyId ? <CopyText value={g.kmsKeyId} label="KMS key" /> : "Default (AWS owned key)" },
                { label: "Created", value: stamp(g.createdAt) },
                { label: "ARN", value: <CopyText value={g.arn} label="log group ARN" /> },
                { label: "Subscription filters", value: g.subscriptionFilters.length || none },
              ]}
            />
          </ConsoleContainer>
          <SearchPanel group={g.name} onFilter={(pattern) => setDialog({ kind: "filter", pattern })} />
          <FiltersPanel g={g} onCreate={() => setDialog({ kind: "filter", pattern: "" })} />
          <SubscriptionsPanel filters={g.subscriptionFilters} />
          <StreamsPanel g={g} />
          {dialog?.kind === "retention" ? <RetentionDialog group={g.name} days={g.retentionDays} onClose={() => setDialog(null)} /> : null}
          {dialog?.kind === "filter" ? <MetricFilterDialog group={g.name} pattern={dialog.pattern} onClose={() => setDialog(null)} /> : null}
        </>
      ) : null}
    </DetailPage>
  );
}
