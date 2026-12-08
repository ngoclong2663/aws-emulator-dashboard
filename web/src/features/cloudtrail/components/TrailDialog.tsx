"use client";

import { useState } from "react";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";
import { useBuckets } from "@/features/s3/hooks/use-buckets";
import { ApiClientError } from "@/lib/api-client";

import { usePutTrail } from "../hooks/use-cloudtrail";
import { trailSchema } from "../schemas/cloudtrail-schemas";
import type { TTrail } from "../types";
import { Toggle } from "./parts";
import { PolicyFix } from "./PolicyFix";

const err = (message: string | undefined) => (message ? [{ message }] : []);

export function BucketSelect({ value, onChange, issue, hint }: { value: string; onChange: (v: string) => void; issue?: string; hint: string }) {
  const query = useBuckets();
  const options = (query.data?.buckets ?? []).map((b) => ({ value: b.name, label: b.name }));
  return (
    <Field data-invalid={Boolean(issue)}>
      <FieldLabel>Bucket</FieldLabel>
      {options.length ? (
        <ConsoleSelect label="Bucket" value={value} onChange={onChange} options={options} />
      ) : (
        <p className="text-sm">{query.isPending ? "Loading the buckets…" : "No buckets yet: create one on the S3 pages first."}</p>
      )}
      <FieldDescription>{hint}</FieldDescription>
      <FieldError errors={err(issue)} />
    </Field>
  );
}

type TrailDialogProps = { trail: TTrail | null; onClose: () => void; onSaved: (name: string) => void };

/** Create a trail, or change its bucket, prefix, regions and validation. */
export function TrailDialog({ trail, onClose, onSaved }: TrailDialogProps) {
  const put = usePutTrail();
  const f = useDialogSave(put, "CloudTrail refused the trail");
  const [name, setName] = useState(trail?.name ?? "");
  const [bucket, setBucket] = useState(trail?.bucket ?? "");
  const [prefix, setPrefix] = useState(trail?.prefix ?? "");
  const [multiRegion, setMultiRegion] = useState(trail?.multiRegion ?? true);
  const [validation, setValidation] = useState(trail?.validation ?? false);
  const [logging, setLogging] = useState(true);
  const e = put.error;
  const needed = e instanceof ApiClientError && e.code === "BUCKET_POLICY_MISSING" ? String(e.details?.needed ?? "") : "";
  const submit = () =>
    f.save(
      trailSchema,
      { name, bucket, prefix, multiRegion, validation, logging, update: Boolean(trail) },
      { toast: () => (trail ? `Trail ${name} saved` : `Trail ${name} created${logging ? " and logging" : ""}`), then: (r) => (onSaved(r.name), onClose()) },
    );
  return (
    <FormDialog
      title={trail ? `Edit ${trail.name}` : "Create trail"}
      description={trail ? "CloudTrail checks the bucket's policy again when the bucket or prefix changes." : "A trail delivers the calls it records to an S3 bucket, as gzipped JSON files."}
      submitLabel={trail ? "Save" : "Create trail"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        submit();
      }}
    >
      {needed ? (
        <PolicyFix service="cloudtrail" bucket={bucket} prefix={prefix} needed={needed} title={`CloudTrail refused: the policy of ${bucket} doesn't let it deliver`} onAdded={submit} />
      ) : (
        <Refused problem={f.problem} title="Not saved" />
      )}
      {trail ? null : <TextField id="trail-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="3 to 128 letters, numbers, periods, underscores and dashes. It can't change later." />}
      <BucketSelect value={bucket} onChange={setBucket} issue={f.issues.bucket} hint="The bucket's policy must let cloudtrail.amazonaws.com read its ACL and write under AWSLogs/. Files count against the emulator's 1,000 objects per bucket." />
      <TextField id="trail-prefix" label="Key prefix (optional)" value={prefix} onChange={setPrefix} issue={f.issues.prefix} hint="Files go under <prefix>/AWSLogs/<account>/CloudTrail/." mono />
      <Toggle checked={multiRegion} onChange={setMultiRegion} label="All regions" hint="Records calls in every region. The emulator has one." />
      <Toggle checked={validation} onChange={setValidation} label="Log file validation" hint="AWS adds signed digest files to prove the logs weren't changed. The emulator accepts it, but delivers no digest files." />
      {trail ? null : <Toggle checked={logging} onChange={setLogging} label="Start logging" hint="A new trail records nothing until logging starts." />}
    </FormDialog>
  );
}
