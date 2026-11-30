"use client";

import type { UseFormRegisterReturn } from "react-hook-form";

import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { formatCount } from "@/lib/format";

import { byteLength, TIER_MAX_BYTES } from "../schemas/ssm-schemas";

type ValueFieldProps = {
  id: string;
  value: string;
  tier: keyof typeof TIER_MAX_BYTES;
  error?: { message?: string };
  registration: UseFormRegisterReturn;
};

/** The value box, with the byte count that decides whether it fits the tier. */
export function ValueField({ id, value, tier, error, registration }: ValueFieldProps) {
  const bytes = byteLength(value);
  const max = TIER_MAX_BYTES[tier];
  return (
    <Field data-invalid={Boolean(error)}>
      <FieldLabel htmlFor={id}>Value</FieldLabel>
      <Textarea id={id} spellCheck={false} autoComplete="off" rows={4} aria-invalid={Boolean(error)} className="max-h-72 border-control font-mono text-[13px]" {...registration} />
      <FieldDescription className="num">
        {formatCount(bytes)} of {formatCount(max)} bytes.
        {tier === "Standard" && bytes > max ? " Choose the Advanced tier for up to 8,192 bytes." : ""}
      </FieldDescription>
      <FieldError errors={[error]} />
    </Field>
  );
}
