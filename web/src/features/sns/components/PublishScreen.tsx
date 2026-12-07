"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useWatch } from "react-hook-form";
import { XIcon } from "lucide-react";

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

import { type TPublishOutcome, usePublish } from "../hooks/use-publish";
import { useTopic, useTopics } from "../hooks/use-sns";
import { deliveryText, nameOf, publishHref } from "../lib/sns";
import type { TTopicDetails } from "../types";
import { EndpointText, ROOT, SnsNotice, TopicLink } from "./parts";

/** The emulator counts a delivery within a second or two. */
const WATCH_MS = 12_000;

const since = (now: number | null, before: number | null) => Math.max(0, (now ?? 0) - (before ?? 0));

function WhereItGoes({ topic, outcome }: { topic: TTopicDetails | undefined; outcome: TPublishOutcome | null }) {
  const [watching, setWatching] = useState(outcome !== null);
  useEffect(() => {
    const timer = setTimeout(() => setWatching(false), WATCH_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!topic) return <StatusIndicator type="pending">Reading the topic&apos;s subscriptions</StatusIndicator>;
  const delivered = outcome ? since(topic.counts.delivered, outcome.before.delivered) : 0;
  const failed = outcome ? since(topic.counts.failed, outcome.before.failed) : 0;
  return (
    <div className="flex flex-col gap-4" aria-live="polite">
      {outcome ? (
        <div className="flex flex-col gap-1">
          <p className="num break-all">Message ID {outcome.messageId}</p>
          {outcome.sequenceNumber ? <p className="num break-all text-counter">Sequence number {outcome.sequenceNumber}</p> : null}
          {failed > 0 ? <StatusIndicator type="error">{pluralize(failed, "delivery", "deliveries")} failed since it was published.</StatusIndicator> : null}
          {delivered > 0 ? <StatusIndicator type="success">{pluralize(delivered, "delivery", "deliveries")} made since it was published.</StatusIndicator> : null}
          {watching ? <StatusIndicator type="pending">Watching the topic&apos;s deliveries</StatusIndicator> : delivered + failed === 0 ? <StatusIndicator type="warning">The emulator recorded no delivery: look in each queue.</StatusIndicator> : null}
        </div>
      ) : null}
      {topic.subscriptions.length === 0 ? (
        <ConsoleAlert type="warning" title="No subscriptions">
          A message published to {topic.name} reaches no one.
        </ConsoleAlert>
      ) : (
        <ul className="flex flex-col">
          {topic.subscriptions.map((s) => {
            const verdict = deliveryText(s);
            return (
              <li key={s.arn ?? `${s.protocol} ${s.endpoint}`} className="flex flex-col gap-1 border-b border-rule py-3 last:border-0">
                <EndpointText s={s} />
                <StatusIndicator type={verdict.type}>{verdict.text}</StatusIndicator>
                {s.protocol === "sqs" && !s.pending ? <span className="text-xs text-counter">{s.raw ? "Gets the message as published" : "Gets SNS's JSON envelope around the message"}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-xs text-counter">
        Each subscription&apos;s details are on <TopicLink arn={topic.arn} />. SNS counts deliveries per topic, not per subscription.
      </p>
    </div>
  );
}

export function PublishScreen({ arn }: { arn: string }) {
  const router = useRouter();
  const topics = useTopics();
  const topic = useTopic(arn, 1_000);
  const p = usePublish(arn, () => topic.data?.counts);
  const fifo = arn.endsWith(".fifo");
  const content = topic.data?.contentBasedDeduplication ?? false;
  const attributeErrors = p.errors.attributes;
  const types = useWatch({ control: p.form.control, name: "attributes" }) ?? [];
  const names = [...new Set([...(topics.data?.topics ?? []).map((t) => t.arn), ...(arn ? [arn] : [])])].sort();
  return (
    <PageContent>
      <ConsoleBreadcrumbs items={[ROOT, { label: "Publish message" }]} />
      <h1 className="text-2xl leading-8 font-bold">Publish message</h1>
      <SnsNotice />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-2">
        <ConsoleContainer title="Message" description="Every subscription gets a copy, unless its filter policy drops it.">
          <form onSubmit={p.publish} noValidate className="flex flex-col gap-4">
            <Field>
              <FieldLabel>Topic</FieldLabel>
              <ConsoleSelect label="Topic" value={arn} onChange={(next) => router.push(publishHref(next))} options={names.map((n) => ({ value: n, label: nameOf(n) }))} />
            </Field>
            <Field data-invalid={Boolean(p.errors.subject)}>
              <FieldLabel htmlFor="sns-subject">Subject (optional)</FieldLabel>
              <Input id="sns-subject" autoComplete="off" {...p.form.register("subject")} />
              <FieldDescription>Email subscriptions use it as the subject; queues see it in the envelope.</FieldDescription>
              <FieldError errors={[p.errors.subject]} />
            </Field>
            <Field data-invalid={Boolean(p.errors.message)}>
              <FieldLabel htmlFor="sns-message">Message</FieldLabel>
              <Textarea id="sns-message" spellCheck={false} className="h-36 resize-y rounded-lg border-control font-mono text-[13px] leading-5" {...p.form.register("message")} />
              <FieldDescription>Any text up to 256 KB. A filter policy on the body needs JSON.</FieldDescription>
              <FieldError errors={[p.errors.message]} />
            </Field>
            {fifo ? (
              <>
                <Field data-invalid={Boolean(p.errors.groupId)}>
                  <FieldLabel htmlFor="sns-group">Message group ID</FieldLabel>
                  <Input id="sns-group" autoComplete="off" spellCheck={false} placeholder="order-1001" {...p.form.register("groupId")} />
                  <FieldDescription>Messages of one group arrive in order. A FIFO topic needs one.</FieldDescription>
                  <FieldError errors={[p.errors.groupId]} />
                </Field>
                <Field data-invalid={Boolean(p.errors.deduplicationId)}>
                  <FieldLabel htmlFor="sns-dedup">Deduplication ID{content ? " (optional)" : ""}</FieldLabel>
                  <Input id="sns-dedup" autoComplete="off" spellCheck={false} {...p.form.register("deduplicationId")} />
                  <FieldDescription>{content ? "Content-based deduplication is on: the same message within 5 minutes is dropped." : "The same ID within 5 minutes is dropped. This topic has no content-based deduplication, so it needs one."}</FieldDescription>
                  <FieldError errors={[p.errors.deduplicationId]} />
                </Field>
              </>
            ) : null}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 font-bold">Message attributes</legend>
              <p className="text-xs text-counter">Filter policies on attributes match these. A queue gets them as message attributes with raw delivery.</p>
              {p.attributes.fields.map((field, i) => (
                <div key={field.id} className="grid grid-cols-[minmax(0,1fr)_7rem_minmax(0,1fr)_auto] items-start gap-2">
                  <Field data-invalid={Boolean(attributeErrors?.[i]?.name)}>
                    <Input aria-label={`Attribute ${i + 1} name`} placeholder="kind" autoComplete="off" spellCheck={false} {...p.form.register(`attributes.${i}.name`)} />
                    <FieldError errors={[attributeErrors?.[i]?.name]} />
                  </Field>
                  <ConsoleSelect
                    label={`Attribute ${i + 1} type`}
                    value={types[i]?.type ?? "String"}
                    onChange={(v) => p.form.setValue(`attributes.${i}.type`, v)}
                    options={[
                      { value: "String", label: "String" },
                      { value: "Number", label: "Number" },
                    ]}
                  />
                  <Field data-invalid={Boolean(attributeErrors?.[i]?.value)}>
                    <Input aria-label={`Attribute ${i + 1} value`} placeholder="order" autoComplete="off" spellCheck={false} {...p.form.register(`attributes.${i}.value`)} />
                    <FieldError errors={[attributeErrors?.[i]?.value]} />
                  </Field>
                  <ConsoleButton type="button" variant="icon" aria-label={`Remove attribute ${i + 1}`} onClick={() => p.attributes.remove(i)}>
                    <XIcon className="size-4" />
                  </ConsoleButton>
                </div>
              ))}
              <FieldError errors={[attributeErrors?.root ?? (attributeErrors?.message ? { message: attributeErrors.message } : undefined)]} />
              {p.attributes.fields.length < 10 ? (
                <div>
                  <ConsoleButton type="button" onClick={p.addAttribute}>
                    Add attribute
                  </ConsoleButton>
                </div>
              ) : null}
            </fieldset>
            {p.error ? (
              <ConsoleAlert type="error" title="SNS refused the message">
                {p.error}
              </ConsoleAlert>
            ) : null}
            <div>
              <ConsoleButton type="submit" variant="primary" disabled={p.isSubmitting || !arn}>
                Publish message
              </ConsoleButton>
            </div>
          </form>
        </ConsoleContainer>
        <ConsoleContainer title={p.outcome ? "Message published" : "Where it goes"}>
          {topic.isError ? <p className="text-negative">{topic.error.message}</p> : <WhereItGoes key={p.outcome?.messageId ?? "before"} topic={topic.data} outcome={p.outcome} />}
        </ConsoleContainer>
      </div>
    </PageContent>
  );
}
