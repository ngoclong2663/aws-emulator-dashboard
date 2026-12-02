"use client";

import { useEffect, useState } from "react";

import { PageContent } from "@/components/app-shell/AppShell";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleBreadcrumbs } from "@/components/console/ConsoleBreadcrumbs";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { pluralize } from "@/lib/format";

import { useBuses, useRule } from "../hooks/use-events";
import { type TOutcome, useSendEvent } from "../hooks/use-send-event";
import type { TMatch, TTarget } from "../types";
import { AccessText, EventsNotice, ROOT, RuleLink, TargetText } from "./parts";

/** The emulator counts a failure within a second or two. */
const WATCH_MS = 12_000;

/** `recorded`: the emulator wrote down what became of the deliveries. When its metrics are full, it doesn't. */
const sentence = (targets: TTarget[], failed: number, recorded: boolean, watching: boolean) => {
  if (targets.length === 0) return <StatusIndicator type="warning">It has no targets: nothing receives the event.</StatusIndicator>;
  if (failed > 0) return <StatusIndicator type="error">{pluralize(failed, "delivery", "deliveries")} failed since the event was sent.</StatusIndicator>;
  if (targets.every((t) => t.access === "refused" || t.access === "missing")) return <StatusIndicator type="error">None of its targets can receive the event.</StatusIndicator>;
  if (watching) return <StatusIndicator type="pending">Watching for failed deliveries</StatusIndicator>;
  if (!recorded) return <StatusIndicator type="warning">The emulator recorded no result: look in the target.</StatusIndicator>;
  return <StatusIndicator type="success">No delivery failed.</StatusIndicator>;
};

/** One rule that matches. `baseline`: the failures it had before the event, or null when none was sent. */
function MatchedRule({ bus, rule, baseline }: { bus: string; rule: TMatch; baseline: number | null }) {
  const [watching, setWatching] = useState(baseline !== null);
  useEffect(() => {
    const timer = setTimeout(() => setWatching(false), WATCH_MS);
    return () => clearTimeout(timer);
  }, []);
  const query = useRule(bus, rule.name, watching ? 1_000 : false);
  const targets = query.data?.targets ?? [];
  const enabled = rule.state.startsWith("ENABLED");
  const failed = baseline === null ? 0 : Math.max(0, (query.data?.failedLastHour ?? 0) - baseline);
  return (
    <li className="flex flex-col gap-1.5 border-b border-rule py-3 last:border-0">
      <RuleLink bus={bus} name={rule.name} />
      {!enabled ? (
        <StatusIndicator type="warning">It is disabled: it delivers nothing.</StatusIndicator>
      ) : query.isError ? (
        <p className="text-negative">{query.error.message}</p>
      ) : !query.data ? (
        <StatusIndicator type="pending">Reading its targets</StatusIndicator>
      ) : (
        <>
          {baseline === null && targets.length > 0 ? null : sentence(targets, failed, query.data.failedLastHour !== null, watching)}
          <ul className="flex flex-col gap-1">
            {targets.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-x-3">
                <TargetText arn={t.arn} access={t.access} />
                <AccessText access={t.access} arn={t.arn} />
              </li>
            ))}
          </ul>
        </>
      )}
    </li>
  );
}

function Outcome({ outcome }: { outcome: TOutcome }) {
  const matched = outcome.rules.filter((r) => r.matches);
  const others = outcome.rules.filter((r) => !r.matches);
  const sent = outcome.sentId !== null;
  return (
    <ConsoleContainer
      title={sent ? "Event sent" : "Rules checked"}
      description={sent ? <span className="num break-all">Event ID {outcome.sentId}</span> : "Nothing was sent."}
    >
      <div className="flex flex-col gap-4" aria-live="polite">
        {matched.length === 0 ? (
          <ConsoleAlert type="warning" title={sent ? "No rule matched: the event is lost" : "No rule matches: the event would be lost"}>
            {outcome.rules.length === 0 ? `The bus ${outcome.bus} has no rules with an event pattern.` : `Compare it with the patterns of ${outcome.bus}.`}
          </ConsoleAlert>
        ) : (
          <div>
            <h3 className="font-bold">{pluralize(matched.length, sent ? "rule matched" : "rule matches", sent ? "rules matched" : "rules match")}</h3>
            <ul>
              {matched.map((r) => (
                <MatchedRule key={`${outcome.sentId} ${r.name}`} bus={outcome.bus} rule={r} baseline={sent ? (r.failedLastHour ?? 0) : null} />
              ))}
            </ul>
          </div>
        )}
        {others.length > 0 ? (
          <div>
            <h3 className="font-bold">{pluralize(others.length, "rule doesn't match", "rules don't match")}</h3>
            <p className="flex max-h-40 flex-wrap gap-x-3 overflow-y-auto">
              {others.map((r) => (
                <RuleLink key={r.name} bus={outcome.bus} name={r.name} />
              ))}
            </p>
          </div>
        ) : null}
      </div>
    </ConsoleContainer>
  );
}

export function SendEventScreen({ bus: initial }: { bus: string }) {
  const buses = useBuses();
  const { form, bus, chooseBus, check, send, outcome, error, errors, isSubmitting } = useSendEvent(initial);
  const names = [...new Set([...(buses.data?.buses ?? []).map((b) => b.name), bus])].sort();
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[ROOT, { label: "Send event" }]} />
      <h1 className="text-2xl leading-8 font-bold">Send event</h1>
      <EventsNotice />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-2">
        <ConsoleContainer title="Event" description="Rules are asked first, so you see where it goes.">
          <form onSubmit={send} noValidate className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Event bus</FieldLabel>
              <ConsoleSelect label="Event bus" value={bus} onChange={chooseBus} options={names.map((n) => ({ value: n, label: n }))} />
              <FieldError errors={[errors.bus]} />
            </Field>
            <Field data-invalid={Boolean(errors.source)}>
              <FieldLabel htmlFor="event-source">Source</FieldLabel>
              <Input id="event-source" autoComplete="off" spellCheck={false} placeholder="my.shop" {...form.register("source")} />
              <FieldError errors={[errors.source]} />
            </Field>
            <Field data-invalid={Boolean(errors.detailType)}>
              <FieldLabel htmlFor="event-type">Detail type</FieldLabel>
              <Input id="event-type" autoComplete="off" spellCheck={false} placeholder="Order placed" {...form.register("detailType")} />
              <FieldError errors={[errors.detailType]} />
            </Field>
            <Field data-invalid={Boolean(errors.detail)}>
              <FieldLabel htmlFor="event-detail">Detail</FieldLabel>
              <Textarea id="event-detail" spellCheck={false} className="h-40 resize-y rounded-lg border-control font-mono text-[13px] leading-5" {...form.register("detail")} />
              <FieldDescription>A JSON object.</FieldDescription>
              <FieldError errors={[errors.detail]} />
            </Field>
            {error ? (
              <ConsoleAlert type="error" title="That didn't work">
                {error}
              </ConsoleAlert>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
                Send event
              </ConsoleButton>
              <ConsoleButton type="button" disabled={isSubmitting} onClick={check}>
                Check rules only
              </ConsoleButton>
            </div>
          </form>
        </ConsoleContainer>
        {outcome ? (
          <Outcome outcome={outcome} />
        ) : (
          <ConsoleContainer title="Where it goes">
            <p className="text-muted-foreground">The rules that match, their targets, and whether a delivery failed are shown here.</p>
          </ConsoleContainer>
        )}
      </div>
    </PageContent>
  );
}
