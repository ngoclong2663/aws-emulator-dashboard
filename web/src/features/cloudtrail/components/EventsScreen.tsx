"use client";

import { useState } from "react";
import Link from "next/link";
import { RefreshCwIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { ListPage } from "@/components/console/ResourcePages";
import { SimpleTable } from "@/components/console/SimpleTable";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { pluralize } from "@/lib/format";

import { useEvents } from "../hooks/use-cloudtrail";
import { eventHref, READ_ONLY_LABELS, SERVICE_FILTERS } from "../lib/cloudtrail";
import type { TEventsQuery } from "../schemas/cloudtrail-schemas";
import type { TEventSummary } from "../types";
import { linkClass, none, Result, ROOT, stamp, Toggle, TrailNotice } from "./parts";

type TReadOnly = TEventsQuery["readOnly"];

const EMPTY: TEventsQuery = { name: "", user: "", source: "", readOnly: "false", errors: "false", start: "", end: "", next: "" };

/** "2026-12-08T13:20" from the browser's date and time field, as an ISO time. */
const isoOf = (local: string) => (local ? new Date(local).toISOString() : "");

function UserCell({ e }: { e: TEventSummary }) {
  if (e.internal) return <span title="The emulator's own call, such as AWS Config's recorder polling">The emulator</span>;
  return (
    <span className="break-all">
      {e.user}
      {e.byEmulator ? <span className="block text-xs text-counter">the emulator&apos;s user, or another IAM user</span> : null}
    </span>
  );
}

export function EventsScreen() {
  const [draft, setDraft] = useState({ name: "", user: "", start: "", end: "" });
  const [query, setQuery] = useState<TEventsQuery>(EMPTY);
  // Tokens of the pages before this one, for "Newer events".
  const [before, setBefore] = useState<string[]>([]);
  const events = useEvents(query);
  const rows = events.data?.events ?? [];
  const apply = (patch: Partial<TEventsQuery>) => {
    setBefore([]);
    setQuery((q) => ({ ...q, ...patch, next: "" }));
  };
  const search = () => apply({ name: draft.name.trim(), user: draft.user.trim(), start: isoOf(draft.start), end: isoOf(draft.end) });
  const filtered = query.name || query.user || query.source || query.errors === "true" || query.start || query.end;
  return (
    <ListPage
      root={ROOT}
      title="Event history"
      count={events.data ? rows.length : undefined}
      description="Every API call made to the emulator, newest first: who made it, what it acted on, and whether it was refused. Open one to read the whole event."
      notice={<TrailNotice />}
      query={events}
      actions={
        <ConsoleButton aria-label="Refresh" onClick={() => void events.refetch()} disabled={events.isFetching}>
          <RefreshCwIcon className="size-4" aria-hidden />
        </ConsoleButton>
      }
    >
      <div className="flex flex-col gap-4">
        <form
          className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] items-end gap-3"
          onSubmit={(ev) => {
            ev.preventDefault();
            search();
          }}
        >
          <Field>
            <FieldLabel htmlFor="ev-name">Event name</FieldLabel>
            <Input id="ev-name" value={draft.name} placeholder="CreateQueue" autoComplete="off" spellCheck={false} onChange={(ev) => setDraft({ ...draft, name: ev.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="ev-user">User or role session</FieldLabel>
            <Input id="ev-user" value={draft.user} placeholder="emulator" autoComplete="off" spellCheck={false} onChange={(ev) => setDraft({ ...draft, user: ev.target.value })} />
          </Field>
          <Field>
            <FieldLabel>Service</FieldLabel>
            <ConsoleSelect label="Service" value={query.source || "any"} onChange={(v) => apply({ source: v === "any" ? "" : v })} options={SERVICE_FILTERS.map((s) => ({ value: s.value || "any", label: s.label }))} />
          </Field>
          <Field>
            <FieldLabel>Calls</FieldLabel>
            <ConsoleSelect<TReadOnly>
              label="Calls"
              value={query.readOnly}
              onChange={(v) => apply({ readOnly: v })}
              options={(["false", "true", "all"] as const).map((v) => ({ value: v, label: READ_ONLY_LABELS[v] }))}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ev-start">From</FieldLabel>
            <Input id="ev-start" type="datetime-local" value={draft.start} onChange={(ev) => setDraft({ ...draft, start: ev.target.value })} />
          </Field>
          <Field>
            <FieldLabel htmlFor="ev-end">To</FieldLabel>
            <Input id="ev-end" type="datetime-local" value={draft.end} onChange={(ev) => setDraft({ ...draft, end: ev.target.value })} />
          </Field>
          <div className="flex items-center gap-3 pb-1">
            <ConsoleButton type="submit" variant="primary">
              Search
            </ConsoleButton>
            {filtered ? (
              <ConsoleButton
                type="button"
                onClick={() => {
                  setDraft({ name: "", user: "", start: "", end: "" });
                  setBefore([]);
                  setQuery({ ...EMPTY, readOnly: query.readOnly });
                }}
              >
                Clear
              </ConsoleButton>
            ) : null}
          </div>
        </form>
        <Toggle checked={query.errors === "true"} onChange={(on) => apply({ errors: on ? "true" : "false" })} label="Only failed or refused calls" hint="Calls with an error code, such as AccessDenied. The emulator doesn't record every refused call." />
        <p className="text-sm text-counter">
          {events.data ? `${pluralize(rows.length, "event", "events")} found among ${events.data.scanned.toLocaleString("en-US")} read.` : null} Reads outnumber writes, and the emulator&apos;s own reads (AWS Config&apos;s recorder) push older calls out: look for a change soon after you make it.
        </p>
        <SimpleTable<TEventSummary>
          rows={rows}
          keyOf={(e) => e.id}
          empty={filtered ? "No event matches. The history keeps about the newest 20,000 calls." : "No events yet."}
          columns={[
            { header: "Time", cell: (e) => stamp(e.time) },
            {
              header: "Event name",
              cell: (e) => (
                <Link href={eventHref(e.id)} className={linkClass}>
                  {e.name}
                </Link>
              ),
            },
            { header: "User", cell: (e) => <UserCell e={e} /> },
            { header: "Service", cell: (e) => e.service },
            {
              header: "Resource",
              cell: (e) =>
                e.resource ? (
                  <span className="break-all">
                    <span className="block text-xs text-counter">{e.resource.type}</span>
                    {e.resource.href ? (
                      <Link href={e.resource.href} className={linkClass}>
                        {e.resource.name}
                      </Link>
                    ) : (
                      e.resource.name
                    )}
                  </span>
                ) : (
                  none
                ),
            },
            { header: "Result", cell: (e) => <Result error={e.error} /> },
          ]}
        />
        <div className="flex justify-end gap-2">
          <ConsoleButton
            disabled={!before.length || events.isFetching}
            onClick={() => {
              const prev = before.at(-1) ?? "";
              setBefore(before.slice(0, -1));
              setQuery({ ...query, next: prev });
            }}
          >
            Newer events
          </ConsoleButton>
          <ConsoleButton
            disabled={!events.data?.next || events.isFetching}
            onClick={() => {
              setBefore([...before, query.next]);
              setQuery({ ...query, next: events.data?.next ?? "" });
            }}
          >
            Older events
          </ConsoleButton>
        </div>
      </div>
    </ListPage>
  );
}
