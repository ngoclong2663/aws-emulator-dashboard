"use client";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { usePutRecord } from "../hooks/use-put-record";

export function PutRecordPanel({ stream }: { stream: string }) {
  const p = usePutRecord(stream);
  return (
    <ConsoleContainer title="Put record" description="The partition key picks the shard: records with one key stay in order.">
      <form onSubmit={p.put} noValidate className="flex flex-col gap-4">
        <Field data-invalid={Boolean(p.errors.partitionKey)}>
          <FieldLabel htmlFor="put-key">Partition key</FieldLabel>
          <Input id="put-key" autoComplete="off" spellCheck={false} placeholder="user-42" {...p.form.register("partitionKey")} />
          <FieldError errors={[p.errors.partitionKey]} />
        </Field>
        <Field data-invalid={Boolean(p.errors.data)}>
          <FieldLabel htmlFor="put-data">Data</FieldLabel>
          <Textarea id="put-data" spellCheck={false} placeholder='{"page": "/cart"}' className="h-24 resize-y rounded-lg border-control font-mono text-[13px] leading-5" {...p.form.register("data")} />
          <FieldDescription>Text, sent as UTF-8. At most 1 MiB with the key.</FieldDescription>
          <FieldError errors={[p.errors.data]} />
        </Field>
        <Field data-invalid={Boolean(p.errors.explicitHashKey)}>
          <FieldLabel htmlFor="put-hash">Explicit hash key (optional)</FieldLabel>
          <Input id="put-hash" autoComplete="off" spellCheck={false} inputMode="numeric" {...p.form.register("explicitHashKey")} />
          <FieldDescription>A number from 0 to 2^128 - 1 that picks the shard instead of the key&apos;s hash.</FieldDescription>
          <FieldError errors={[p.errors.explicitHashKey]} />
        </Field>
        {p.error ? (
          <ConsoleAlert type="error" title="Kinesis refused the record">
            {p.error}
          </ConsoleAlert>
        ) : null}
        <div>
          <ConsoleButton type="submit" variant="primary" disabled={p.isSubmitting}>
            Put record
          </ConsoleButton>
        </div>
        {p.puts.length ? (
          <ul aria-label="Records put" aria-live="polite" className="flex flex-col gap-1 text-sm">
            {p.puts.map((r) => (
              <li key={r.sequenceNumber} className="flex flex-wrap gap-x-2">
                <span>
                  Key <span className="font-bold">{r.partitionKey}</span> went to <span className="font-mono whitespace-nowrap">{r.shardId}</span>
                </span>
                <span className="num break-all text-counter">{r.sequenceNumber}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </form>
    </ConsoleContainer>
  );
}
