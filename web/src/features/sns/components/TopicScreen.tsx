"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { DetailPage, PairsPanel } from "@/components/console/ResourcePages";
import { StatusIndicator } from "@/components/console/StatusIndicator";
import { JsonBlock } from "@/features/iam/components/JsonBlock";
import { prettyJson } from "@/features/events/lib/targets";
import { pluralize } from "@/lib/format";

import { useTopic, useUnsubscribe } from "../hooks/use-sns";
import { accessText, deliveryText, endpointInfo, hasFilter, keyAccessText, keyHref, nameOf, publishHref } from "../lib/sns";
import type { TSubscription, TTopicDetails } from "../types";
import { EditSubscriptionDialog } from "./EditSubscriptionDialog";
import { Count, EndpointText, Fixes, linkClass, ROOT, SnsNotice } from "./parts";

function SubscriptionPanel({ topic, s, onEdit, onRemove }: { topic: TTopicDetails; s: TSubscription; onEdit: () => void; onRemove: () => void }) {
  const verdict = deliveryText(s);
  const c = s.check;
  const { kind, name } = endpointInfo(s.protocol, s.endpoint);
  return (
    <ConsoleContainer
      title={`${kind} ${name}`}
      actions={
        s.arn ? (
          <div className="flex gap-2">
            <ConsoleButton onClick={onEdit}>Edit</ConsoleButton>
            <ConsoleButton onClick={onRemove}>Unsubscribe</ConsoleButton>
          </div>
        ) : null
      }
    >
      <div className="flex flex-col gap-4">
        <KeyValueGrid
          items={[
            { label: "Endpoint", value: <EndpointText s={s} /> },
            { label: "Delivery", value: <StatusIndicator type={verdict.type}>{verdict.text}</StatusIndicator> },
            ...(c?.access ? [{ label: s.protocol === "lambda" ? "Permission" : "Queue policy", value: <StatusIndicator type={accessText(c.access, s.protocol).type}>{accessText(c.access, s.protocol).text}</StatusIndicator> }] : []),
            ...(c?.key
              ? [
                  {
                    label: "Queue's key",
                    value: (
                      <span className="flex flex-col">
                        {c.key.arn ? (
                          <Link href={keyHref(c.key.arn)} className={`${linkClass} break-all`}>
                            {c.key.id}
                          </Link>
                        ) : (
                          <span className="font-bold break-all">{c.key.id}</span>
                        )}
                        <StatusIndicator type={keyAccessText(c.key.access).type}>{keyAccessText(c.key.access).text}</StatusIndicator>
                      </span>
                    ),
                  },
                ]
              : []),
            ...(s.protocol === "sqs" || s.protocol === "http" || s.protocol === "https" ? [{ label: "Raw message delivery", value: s.raw ? "On: the message as published" : "Off: SNS's JSON envelope" }] : []),
            { label: "Filter policy", value: hasFilter(s) ? `On the message ${s.filterPolicyScope === "MessageBody" ? "body" : "attributes"}` : "None: every message" },
            {
              label: "Dead-letter queue",
              value: s.deadLetterQueueArn ? (
                <span className="flex flex-col">
                  <Link href={`/sqs/${encodeURIComponent(nameOf(s.deadLetterQueueArn))}`} className={linkClass}>
                    {nameOf(s.deadLetterQueueArn)}
                  </Link>
                  {c?.deadLetterAccess ? <StatusIndicator type={accessText(c.deadLetterAccess, "sqs").type}>{accessText(c.deadLetterAccess, "sqs").text}</StatusIndicator> : null}
                </span>
              ) : (
                "None: what can't be delivered is lost"
              ),
            },
            ...(s.arn ? [{ label: "ARN", value: <CopyText value={s.arn} label={`ARN of the subscription to ${name}`} /> }] : []),
          ]}
        />
        {s.filterPolicy && hasFilter(s) ? <JsonBlock text={prettyJson(s.filterPolicy)} label={`Filter policy of ${name}`} /> : null}
        <Fixes s={s} topicArn={topic.arn} />
      </div>
    </ConsoleContainer>
  );
}

function Delivery({ topic }: { topic: TTopicDetails }) {
  if (!topic.counts.failed) return null;
  return (
    <ConsoleAlert type="error" title={`${pluralize(topic.counts.failed, "delivery", "deliveries")} failed in the last hour`}>
      The publisher saw no error. Look at what each subscription needs below.
    </ConsoleAlert>
  );
}

export function TopicScreen({ arn }: { arn: string }) {
  const router = useRouter();
  const query = useTopic(arn);
  const unsubscribe = useUnsubscribe(arn);
  const [editing, setEditing] = useState<TSubscription | null>(null);
  const [removing, setRemoving] = useState<TSubscription | null>(null);
  const t = query.data;
  return (
    <DetailPage
      root={ROOT}
      section="Topics"
      sectionHref="/sns"
      name={nameOf(arn) || "Topic"}
      noun="topic"
      missingCode="TOPIC_NOT_FOUND"
      notice={<SnsNotice />}
      query={query}
      actions={
        t ? (
          <ConsoleButton variant="primary" onClick={() => router.push(publishHref(arn))}>
            Publish message
          </ConsoleButton>
        ) : null
      }
    >
      {t ? (
        <>
          <Delivery topic={t} />
          <ConsoleContainer title="Details">
            <KeyValueGrid
              items={[
                { label: "Type", value: t.fifo ? `FIFO${t.contentBasedDeduplication ? ", content-based deduplication" : ""}` : "Standard" },
                { label: "Display name", value: t.displayName || "-" },
                {
                  label: "Encryption",
                  value: t.kmsKeyId ? (
                    <Link href={keyHref(t.kmsKeyId)} className={`${linkClass} break-all`}>
                      {t.kmsKeyId}
                    </Link>
                  ) : (
                    "None"
                  ),
                },
                { label: "Published, last hour", value: <Count value={t.counts.published} /> },
                { label: "Delivered, last hour", value: <Count value={t.counts.delivered} /> },
                { label: "Failed, last hour", value: <Count value={t.counts.failed} /> },
                { label: "ARN", value: <CopyText value={t.arn} label="topic ARN" /> },
              ]}
            />
          </ConsoleContainer>
          {t.subscriptions.length === 0 ? (
            <ConsoleAlert type="warning" title="This topic has no subscriptions">
              A message published to it reaches no one.
            </ConsoleAlert>
          ) : (
            t.subscriptions.map((s) => <SubscriptionPanel key={s.arn ?? `${s.protocol} ${s.endpoint}`} topic={t} s={s} onEdit={() => setEditing(s)} onRemove={() => setRemoving(s)} />)
          )}
          {t.policy ? (
            <ConsoleContainer title="Access policy" description="Who may publish to the topic and subscribe to it.">
              <JsonBlock text={prettyJson(t.policy)} label="Topic access policy" />
            </ConsoleContainer>
          ) : null}
          <PairsPanel title="Tags" pairs={t.tags} empty="No tags." />
          {editing ? <EditSubscriptionDialog topicArn={arn} s={editing} onClose={() => setEditing(null)} /> : null}
          <ConfirmDeleteDialog
            open={removing !== null}
            title="Unsubscribe"
            description={removing ? `${endpointInfo(removing.protocol, removing.endpoint).kind} ${endpointInfo(removing.protocol, removing.endpoint).name} stops receiving this topic's messages.` : ""}
            confirmText={removing ? endpointInfo(removing.protocol, removing.endpoint).name : ""}
            action="Unsubscribe"
            pendingText="Unsubscribing…"
            pending={unsubscribe.isPending}
            onConfirm={() => removing?.arn && unsubscribe.mutate(removing.arn, { onSuccess: () => setRemoving(null) })}
            onOpenChange={(open) => !open && setRemoving(null)}
          />
        </>
      ) : null}
    </DetailPage>
  );
}
