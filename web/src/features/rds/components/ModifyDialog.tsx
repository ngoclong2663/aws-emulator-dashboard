"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";

import { modifyInstanceApi } from "../api/rds-api";
import { useOptions, useRdsMutation } from "../hooks/use-rds";
import { classOptions } from "../lib/classes";
import { problemOf, problemsOf, toNumber, type TErrors } from "../lib/form";
import { modifyInstanceSchema, type TModifyInstanceBody } from "../schemas/rds-schemas";
import type { TInstanceDetails } from "../types";
import { CheckRow, TextRow } from "./NetworkFields";

const FIELDS = ["instanceClass", "storage", "deletionProtection"] as const;
type TWhen = "later" | "now";

/** Mounted only while open. Starts from what waits, so that choosing the current value again cancels it. */
export function ModifyDialog({ db, onClose }: { db: TInstanceDetails; onClose: () => void }) {
  const waiting = (key: string) => db.pending.find((p) => p.key === key)?.value;
  const [first] = useState({ instanceClass: waiting("Class") ?? db.instanceClass, storage: waiting("Storage (GiB)") ?? String(db.storage), deletionProtection: db.deletionProtection });
  const [values, setValues] = useState(first);
  const [when, setWhen] = useState<TWhen>("later");
  const [errors, setErrors] = useState<TErrors<(typeof FIELDS)[number]>>({});
  const options = useOptions(db.engine, db.engineVersion);
  const save = useRdsMutation((body: TModifyInstanceBody) => modifyInstanceApi(db.id, body));
  const member = db.clusterId !== null;
  const set = (patch: Partial<typeof first>) => {
    setValues((now) => ({ ...now, ...patch }));
    setErrors({});
  };

  const sized = values.instanceClass !== first.instanceClass || values.storage.trim() !== first.storage;
  const changed = sized || values.deletionProtection !== first.deletionProtection;
  // Applying now also works for what already waits.
  const applies = when === "now" && db.pending.length > 0;

  const submit = async () => {
    const parsed = modifyInstanceSchema.safeParse({
      // Sent even when unchanged if something waits: applying now needs something to change.
      instanceClass: values.instanceClass !== first.instanceClass || (applies && !changed) ? values.instanceClass : undefined,
      storage: values.storage.trim() !== first.storage ? toNumber(values.storage) : undefined,
      deletionProtection: values.deletionProtection !== first.deletionProtection ? values.deletionProtection : undefined,
      applyNow: when === "now",
    });
    if (!parsed.success) return setErrors(problemsOf(parsed.error, FIELDS));
    setErrors({});
    try {
      await save.mutateAsync(parsed.data);
      toast.success(`Changed ${db.id}`);
      onClose();
    } catch (err) {
      setErrors(problemOf(err, FIELDS, {}, "The database could not be changed"));
    }
  };

  return (
    <FormDialog
      title="Modify database"
      description={member ? "Its storage and deletion protection belong to the cluster." : undefined}
      submitLabel="Save"
      pending={save.isPending}
      blocked={!changed && !applies}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field>
        <FieldLabel>Class</FieldLabel>
        <ConsoleSelect label="New class" value={values.instanceClass} options={classOptions([...new Set([...(options.data?.classes ?? []), db.instanceClass])], values.instanceClass)} onChange={(instanceClass) => set({ instanceClass })} />
        {errors.instanceClass ? <FieldError>{errors.instanceClass}</FieldError> : null}
      </Field>
      {member ? null : (
        <TextRow id="modify-storage" number label="Storage (GiB)" hint={`Now ${db.storage}. It only grows, by at least 10%.`} error={errors.storage} value={values.storage} onChange={(storage) => set({ storage })} />
      )}
      <Field>
        <FieldLabel>When</FieldLabel>
        <RadioRow
          label="When"
          value={when}
          onChange={setWhen}
          options={[
            { value: "later", label: "In the maintenance window", hint: `${db.maintenanceWindow} UTC` },
            { value: "now", label: "Now", hint: db.pending.length ? "With everything that waits" : "A new class restarts it on AWS" },
          ]}
        />
      </Field>
      {member ? null : (
        <CheckRow label="Deletion protection" hint="Always changes at once." checked={values.deletionProtection} onChange={(deletionProtection) => set({ deletionProtection })} />
      )}
      {errors.deletionProtection || errors.root ? <FieldError>{errors.deletionProtection ?? errors.root}</FieldError> : null}
    </FormDialog>
  );
}
