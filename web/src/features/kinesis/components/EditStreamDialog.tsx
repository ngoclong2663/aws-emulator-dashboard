"use client";

import { useState } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { useUpdateStream } from "../hooks/use-kinesis";
import type { TStreamDetails } from "../types";

export function EditStreamDialog({ stream, onClose }: { stream: TStreamDetails; onClose: () => void }) {
  const update = useUpdateStream(stream.name);
  const [shards, setShards] = useState(String(stream.openShards));
  const [retention, setRetention] = useState(String(stream.retentionHours));
  const [problem, setProblem] = useState<string | null>(null);
  const provisioned = stream.mode === "provisioned";
  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    setProblem(null);
    const body = {
      name: stream.name,
      ...(provisioned && Number(shards) !== stream.openShards ? { shards: Number(shards) } : {}),
      ...(Number(retention) !== stream.retentionHours ? { retentionHours: Number(retention) } : {}),
    };
    if (Object.keys(body).length === 1) return onClose();
    update.mutate(body, { onSuccess: onClose, onError: (err) => setProblem(errorMessage(err, "The stream could not be changed")) });
  };
  return (
    <FormDialog title="Edit stream" description={stream.name} submitLabel="Save changes" pending={update.isPending} onSubmit={submit} onClose={onClose}>
      {provisioned ? (
        <Field>
          <FieldLabel htmlFor="stream-shards">Open shards</FieldLabel>
          <Input id="stream-shards" type="number" min={1} value={shards} onChange={(e) => setShards(e.target.value)} />
          <FieldDescription>Each shard takes 1 MB/s or 1,000 records a second in. One change goes from half to double the current count; the old shards close and stay readable.</FieldDescription>
        </Field>
      ) : (
        <p className="text-sm">An on-demand stream manages its shards.</p>
      )}
      <Field>
        <FieldLabel htmlFor="stream-retention">Retention (hours)</FieldLabel>
        <Input id="stream-retention" type="number" min={24} max={8760} value={retention} onChange={(e) => setRetention(e.target.value)} />
        <FieldDescription>24 to 8,760 hours (365 days). Past 24 hours, and again past 7 days, AWS charges more.</FieldDescription>
      </Field>
      {problem ? (
        <ConsoleAlert type="error" title="Kinesis refused the change">
          {problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
