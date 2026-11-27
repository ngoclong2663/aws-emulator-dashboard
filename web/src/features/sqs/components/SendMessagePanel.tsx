"use client";

import { Controller } from "react-hook-form";
import { toast } from "sonner";
import { XIcon } from "lucide-react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { useSendMessageForm } from "../hooks/use-sqs-forms";

const ATTRIBUTE_TYPES = [
  { value: "String", label: "String" },
  { value: "Number", label: "Number" },
] as const;

export function SendMessagePanel({ queue, fifo }: { queue: string; fifo: boolean }) {
  const { form, attributes, handleSubmit, isSubmitting, errors } = useSendMessageForm(queue, (id) => toast.success(`Sent message ${id.slice(0, 8)}…`));

  return (
    <ConsoleContainer title="Send message" description="Sends to this queue. Up to 1 MiB.">
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        <Field data-invalid={Boolean(errors.body)}>
          <FieldLabel htmlFor="message-body">Message body</FieldLabel>
          <Textarea id="message-body" spellCheck={false} placeholder='{"orderId": 42}' className="h-32 resize-y rounded-lg border-control font-mono text-[13px] leading-5" {...form.register("body")} />
          <FieldError errors={[errors.body]} />
        </Field>

        {fifo ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={Boolean(errors.groupId)}>
              <FieldLabel htmlFor="message-group">Message group ID</FieldLabel>
              <Input id="message-group" autoComplete="off" {...form.register("groupId")} />
              <FieldDescription>Messages in one group are delivered in order.</FieldDescription>
              <FieldError errors={[errors.groupId]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="message-dedup">
                Deduplication ID <span className="font-normal text-counter">- optional</span>
              </FieldLabel>
              <Input id="message-dedup" autoComplete="off" {...form.register("deduplicationId")} />
              <FieldDescription>Needed unless the queue uses content-based deduplication.</FieldDescription>
            </Field>
          </div>
        ) : (
          <Field className="max-w-48" data-invalid={Boolean(errors.delaySeconds)}>
            <FieldLabel htmlFor="message-delay">Delivery delay (s)</FieldLabel>
            <Input id="message-delay" type="number" min={0} max={900} {...form.register("delaySeconds")} />
          </Field>
        )}

        <div className="flex flex-col gap-2">
          <p className="font-bold text-interactive">
            Message attributes <span className="font-normal text-counter">- optional, up to 10</span>
          </p>
          {attributes.fields.map((field, i) => (
            <div key={field.id} className="flex flex-wrap items-center gap-2">
              <Input aria-label="Attribute name" placeholder="Name" className="h-8 w-40" {...form.register(`attributes.${i}.name`)} />
              <Controller
                control={form.control}
                name={`attributes.${i}.type`}
                render={({ field: typeField }) => (
                  <Select items={ATTRIBUTE_TYPES} value={typeField.value} onValueChange={(v) => v && typeField.onChange(v)}>
                    <SelectTrigger aria-label="Attribute type" className="h-8 w-28 rounded-lg border-control">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ATTRIBUTE_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <Input aria-label="Attribute value" placeholder="Value" className="h-8 min-w-40 flex-1" {...form.register(`attributes.${i}.value`)} />
              <ConsoleButton variant="icon" aria-label="Remove attribute" type="button" onClick={() => attributes.remove(i)}>
                <XIcon />
              </ConsoleButton>
            </div>
          ))}
          <ConsoleButton type="button" variant="link" className="w-fit px-0" disabled={attributes.fields.length >= 10} onClick={() => attributes.append({ name: "", type: "String", value: "" })}>
            Add attribute
          </ConsoleButton>
        </div>

        <div>
          <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? "Sending…" : "Send message"}
          </ConsoleButton>
        </div>
      </form>
    </ConsoleContainer>
  );
}
