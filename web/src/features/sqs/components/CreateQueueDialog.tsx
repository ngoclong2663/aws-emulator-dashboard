"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Controller, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDuration } from "@/lib/duration";

import { useQueues } from "../hooks/use-queues";
import { useCreateQueueForm } from "../hooks/use-sqs-forms";

const NO_DLQ = "__none__";

export function CreateQueueDialog({ variant = "primary" }: { variant?: "primary" | "normal" }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const queues = useQueues();
  const { form, handleSubmit, isSubmitting, errors } = useCreateQueueForm((name) => {
    setOpen(false);
    toast.success(`Created queue ${name}`);
    router.push(`/sqs/${encodeURIComponent(name)}`);
  });
  const [fifo, dlq, visibility, retention] = useWatch({
    control: form.control,
    name: ["fifo", "deadLetterQueue", "visibilityTimeout", "retentionSeconds"],
  });
  const dlqOptions = [
    { value: NO_DLQ, label: "None" },
    ...(queues.data?.queues ?? []).filter((q) => (q.type === "fifo") === Boolean(fifo)).map((q) => ({ value: q.name, label: q.name })),
  ];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger render={<ConsoleButton variant={variant} />}>Create queue</DialogTrigger>
      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Create queue</DialogTitle>
            <DialogDescription>Defaults match AWS. You can&apos;t change a queue&apos;s type later.</DialogDescription>
          </DialogHeader>

          <div role="radiogroup" aria-label="Type" className="flex gap-6">
            {[
              [false, "Standard", "At-least-once delivery, best-effort order"],
              [true, "FIFO", "Exactly-once processing, strict order per group"],
            ].map(([value, label, hint]) => (
              <label key={String(label)} className="flex cursor-pointer items-start gap-2">
                <input
                  type="radio"
                  name="queue-type"
                  checked={fifo === value}
                  onChange={() => {
                    form.setValue("fifo", value as boolean);
                    form.setValue("deadLetterQueue", "");
                    const name = form.getValues("name");
                    form.setValue("name", value ? (name.endsWith(".fifo") ? name : `${name}.fifo`) : name.replace(/\.fifo$/, ""));
                  }}
                  className="mt-1 size-4 accent-primary"
                />
                <span>
                  <span className="block font-bold">{label}</span>
                  <span className="text-xs text-counter">{hint}</span>
                </span>
              </label>
            ))}
          </div>

          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="queue-name">Name</FieldLabel>
            <Input id="queue-name" autoComplete="off" spellCheck={false} placeholder={fifo ? "events.fifo" : "orders"} aria-invalid={Boolean(errors.name)} {...form.register("name")} />
            <FieldDescription>Up to 80 characters: letters, digits, hyphens and underscores.{fifo ? " FIFO names end in .fifo." : ""}</FieldDescription>
            <FieldError errors={[errors.name]} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-3">
            <Field data-invalid={Boolean(errors.visibilityTimeout)}>
              <FieldLabel htmlFor="queue-visibility">Visibility timeout (s)</FieldLabel>
              <Input id="queue-visibility" type="number" min={0} max={43200} {...form.register("visibilityTimeout")} />
              <FieldDescription>{formatDuration(Number(visibility) || 0)}</FieldDescription>
              <FieldError errors={[errors.visibilityTimeout]} />
            </Field>
            <Field data-invalid={Boolean(errors.retentionSeconds)}>
              <FieldLabel htmlFor="queue-retention">Retention (s)</FieldLabel>
              <Input id="queue-retention" type="number" min={60} max={1209600} {...form.register("retentionSeconds")} />
              <FieldDescription>{formatDuration(Number(retention) || 0)}</FieldDescription>
              <FieldError errors={[errors.retentionSeconds]} />
            </Field>
            <Field data-invalid={Boolean(errors.delaySeconds)}>
              <FieldLabel htmlFor="queue-delay">Delivery delay (s)</FieldLabel>
              <Input id="queue-delay" type="number" min={0} max={900} {...form.register("delaySeconds")} />
              <FieldError errors={[errors.delaySeconds]} />
            </Field>
          </div>

          {fifo ? (
            <label className="flex w-fit items-center gap-2">
              <input type="checkbox" className="size-4 accent-primary" {...form.register("contentBasedDeduplication")} />
              Content-based deduplication
            </label>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
            <Field data-invalid={Boolean(errors.deadLetterQueue)}>
              <FieldLabel>
                Dead-letter queue <span className="font-normal text-counter">- optional</span>
              </FieldLabel>
              <Controller
                control={form.control}
                name="deadLetterQueue"
                render={({ field }) => (
                  <Select items={dlqOptions} value={field.value || NO_DLQ} onValueChange={(v) => field.onChange(v === NO_DLQ ? "" : (v ?? ""))}>
                    <SelectTrigger aria-label="Dead-letter queue" className="h-8 w-full rounded-lg border-control">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {dlqOptions.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldDescription>Messages received too many times move here. Same type of queue only.</FieldDescription>
              <FieldError errors={[errors.deadLetterQueue]} />
            </Field>
            {dlq ? (
              <Field data-invalid={Boolean(errors.maxReceiveCount)}>
                <FieldLabel htmlFor="queue-max-receives">Maximum receives</FieldLabel>
                <Input id="queue-max-receives" type="number" min={1} max={1000} {...form.register("maxReceiveCount")} />
                <FieldError errors={[errors.maxReceiveCount]} />
              </Field>
            ) : null}
          </div>

          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={() => setOpen(false)}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create queue"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
