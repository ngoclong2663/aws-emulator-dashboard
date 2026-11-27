"use client";

import { useState } from "react";
import { toast } from "sonner";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { CopyText } from "@/components/console/CopyText";
import { KeyValueGrid } from "@/components/console/KeyValueGrid";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { ApiClientError } from "@/lib/api-client";
import { formatDuration } from "@/lib/duration";
import { formatDateTime, formatTime, pluralize } from "@/lib/format";

import { useMessagePoller } from "../hooks/use-messages";
import type { TMessage } from "../types";

function prettyBody(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

function MessageDialog({ message, onClose }: { message: TMessage | null; onClose: () => void }) {
  return (
    <Dialog open={message !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Message</DialogTitle>
          <DialogDescription className="font-mono">{message?.messageId}</DialogDescription>
        </DialogHeader>
        {message ? (
          <div className="flex flex-col gap-4">
            <pre aria-label="Message body" className="max-h-80 overflow-auto rounded-lg bg-raised p-3 font-mono text-[13px] leading-5 break-all whitespace-pre-wrap">
              {prettyBody(message.body)}
            </pre>
            <KeyValueGrid
              items={[
                { label: "Receive count", value: <span className="num">{message.receiveCount}</span> },
                { label: "Sent", value: formatDateTime(message.sentAt) ?? "-" },
                { label: "First received", value: formatDateTime(message.firstReceivedAt) ?? "-" },
                ...(message.groupId ? [{ label: "Message group ID", value: message.groupId }] : []),
                ...(message.deduplicationId ? [{ label: "Deduplication ID", value: <span className="font-mono text-[13px] break-all">{message.deduplicationId}</span> }] : []),
                { label: "Message ID", value: <CopyText value={message.messageId} label="message ID" /> },
              ]}
            />
            {message.attributes.length > 0 ? (
              <div>
                <p className="mb-1 font-bold text-interactive">Message attributes</p>
                <dl className="flex flex-col">
                  {message.attributes.map((a) => (
                    <div key={a.name} className="flex justify-between gap-4 border-b border-rule py-1.5 last:border-0">
                      <dt>
                        {a.name} <span className="text-counter">({a.type})</span>
                      </dt>
                      <dd className="font-mono text-[13px]">{a.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** "Receive messages": an explicit action, because receiving hides messages and counts a receive. */
export function ReceiveMessagesPanel({ queue, visibilityTimeout, maxReceiveCount }: { queue: string; visibilityTimeout: number; maxReceiveCount: number | null }) {
  const poller = useMessagePoller(queue);
  const [open, setOpen] = useState<TMessage | null>(null);
  const { options } = poller;
  const visibilityOptions = [
    { value: "queue", label: `Queue default (${formatDuration(visibilityTimeout)})` },
    { value: "0", label: "0 seconds: return at once" },
    { value: "60", label: "1 minute" },
    { value: "300", label: "5 minutes" },
  ];
  const waitOptions = [0, 5, 10, 20].map((s) => ({ value: String(s), label: s === 0 ? "Don't wait" : `${s} seconds` }));
  const maxOptions = [1, 5, 10].map((n) => ({ value: String(n), label: String(n) }));
  const hidden = options.visibility === "queue" ? visibilityTimeout : options.visibility;

  const poll = async () => {
    try {
      const out = await poller.poll.mutateAsync();
      if (out.messages.length === 0) toast.info("No messages available");
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Polling failed");
    }
  };
  const remove = async () => {
    try {
      await poller.remove.mutateAsync(poller.selected);
      toast.success(`Deleted ${pluralize(poller.selected.length, "message")}`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Delete failed");
    }
  };

  return (
    <ConsoleContainer
      title="Receive messages"
      counter={poller.polledAt ? `(${poller.messages.length})` : undefined}
      description={poller.polledAt ? `Polled at ${formatTime(poller.polledAt)}` : "Poll to see what's waiting in the queue."}
      actions={
        <>
          <ConsoleButton disabled={poller.selected.length === 0 || poller.remove.isPending} onClick={remove}>
            Delete
          </ConsoleButton>
          <ConsoleButton disabled={!poller.polledAt} onClick={poller.clear}>
            Clear
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={poller.poll.isPending} onClick={poll}>
            {poller.poll.isPending ? (options.waitSeconds ? `Waiting up to ${options.waitSeconds}s…` : "Polling…") : "Poll for messages"}
          </ConsoleButton>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <ConsoleAlert type="warning" title="Polling is not read-only">
          Received messages are hidden from other consumers for {formatDuration(hidden)} and their receive count goes up.
          {maxReceiveCount ? ` After ${maxReceiveCount} receives, a message moves to the dead-letter queue.` : ""} Delete messages you&apos;ve handled; the rest come back.
        </ConsoleAlert>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field>
            <FieldLabel>Visibility timeout</FieldLabel>
            <Select
              items={visibilityOptions}
              value={options.visibility === "queue" ? "queue" : String(options.visibility)}
              onValueChange={(v) => poller.setOptions({ ...options, visibility: v === "queue" || !v ? "queue" : Number(v) })}
            >
              <SelectTrigger aria-label="Visibility timeout" className="h-8 w-full rounded-lg border-control">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {visibilityOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Wait time (long polling)</FieldLabel>
            <Select items={waitOptions} value={String(options.waitSeconds)} onValueChange={(v) => poller.setOptions({ ...options, waitSeconds: Number(v ?? 0) })}>
              <SelectTrigger aria-label="Wait time" className="h-8 w-full rounded-lg border-control">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {waitOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Maximum messages</FieldLabel>
            <Select items={maxOptions} value={String(options.max)} onValueChange={(v) => poller.setOptions({ ...options, max: Number(v ?? 10) })}>
              <SelectTrigger aria-label="Maximum messages" className="h-8 w-full rounded-lg border-control">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {maxOptions.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>

        {poller.polledAt && poller.messages.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No messages were available. Messages in flight or delayed aren&apos;t returned.</p>
        ) : poller.messages.length > 0 ? (
          <Table>
            <TableHeader className="[&_tr]:border-border">
              <TableRow className="hover:bg-transparent">
                <DataHead className="w-10">
                  <Checkbox checked={poller.allSelected} onCheckedChange={poller.toggleAll} aria-label="Select all messages" />
                </DataHead>
                <DataHead>Message ID</DataHead>
                <DataHead className="w-[45%]">Body</DataHead>
                <DataHead numeric>Receives</DataHead>
                <DataHead>Sent</DataHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {poller.messages.map((m) => (
                <DataRow key={m.receiptHandle} data-state={poller.selected.includes(m.receiptHandle) ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox checked={poller.selected.includes(m.receiptHandle)} onCheckedChange={() => poller.toggle(m.receiptHandle)} aria-label={`Select message ${m.messageId}`} />
                  </TableCell>
                  <TableCell>
                    <button type="button" onClick={() => setOpen(m)} className="font-mono text-[13px] font-bold text-link hover:text-link-hover hover:underline">
                      {m.messageId.slice(0, 8)}…
                    </button>
                  </TableCell>
                  <TableCell className="max-w-0 truncate font-mono text-[13px]" title={m.body}>
                    {m.body}
                  </TableCell>
                  <TableCell className="num text-right">{m.receiveCount}</TableCell>
                  <TableCell className="num text-interactive">{formatDateTime(m.sentAt) ?? "-"}</TableCell>
                </DataRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
      </div>
      <MessageDialog message={open} onClose={() => setOpen(null)} />
    </ConsoleContainer>
  );
}
