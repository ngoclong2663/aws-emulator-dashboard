"use client";

import { Controller, useWatch } from "react-hook-form";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import { useEditDistribution } from "../hooks/use-edit-distribution";
import type { TDistributionDetails } from "../types";

export function EditDistributionDialog({ d, onClose }: { d: TDistributionDetails; onClose: () => void }) {
  const e = useEditDistribution(d, onClose);
  const geoType = useWatch({ control: e.form.control, name: "geoType" });
  return (
    <FormDialog title="Edit distribution" description={d.name ? `${d.name} (${d.id})` : d.id} submitLabel="Save changes" pending={e.pending} onSubmit={e.submit} onClose={onClose}>
      <Field orientation="horizontal">
        <Controller control={e.form.control} name="enabled" render={({ field }) => <Switch id="dist-enabled" checked={field.value} onCheckedChange={field.onChange} />} />
        <FieldLabel htmlFor="dist-enabled">
          <span className="flex flex-col">
            <span className="font-bold">Enabled</span>
            <span className="text-xs font-normal text-counter">Off: CloudFront answers 403 to every request. A distribution must be disabled before it can be deleted.</span>
          </span>
        </FieldLabel>
      </Field>
      <Field>
        <FieldLabel>Geographic restriction</FieldLabel>
        <Controller
          control={e.form.control}
          name="geoType"
          render={({ field }) => (
            <ConsoleSelect
              label="Geographic restriction"
              value={field.value}
              onChange={field.onChange}
              options={[
                { value: "none", label: "None: every country" },
                { value: "whitelist", label: "Allow list: only these countries" },
                { value: "blacklist", label: "Block list: all but these countries" },
              ]}
            />
          )}
        />
        <FieldDescription>Decided by the viewer&apos;s IP address. The emulator treats every viewer as being in the US.</FieldDescription>
      </Field>
      {geoType !== "none" ? (
        <Field data-invalid={Boolean(e.countriesError)}>
          <FieldLabel htmlFor="dist-countries">Countries</FieldLabel>
          <Input id="dist-countries" autoComplete="off" spellCheck={false} placeholder="DE, FR" aria-invalid={Boolean(e.countriesError)} {...e.form.register("countries")} />
          <FieldDescription>Two-letter codes, separated by commas or spaces.</FieldDescription>
          <FieldError errors={e.countriesError ? [{ message: e.countriesError }] : []} />
        </Field>
      ) : null}
      {e.problem ? (
        <ConsoleAlert type="error" title="CloudFront refused the change">
          {e.problem}
        </ConsoleAlert>
      ) : null}
    </FormDialog>
  );
}
