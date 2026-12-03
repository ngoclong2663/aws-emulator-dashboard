"use client";

import { type UseFormReturn, useWatch } from "react-hook-form";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import type { TComponentValues } from "../hooks/use-component-form";
import { FIELDS, HAS_ADDRESS, type TFieldSpec } from "../lib/fields";
import { KIND_INFO, type TComponent, type TDesign } from "../model/design";

/** Select values can't be null: "no component" is this. */
const TEXT = "-";

type ComponentFieldsProps = { design: TDesign; component: TComponent; form: UseFormReturn<TComponentValues> };

/** The component's name and its options, from FIELDS. */
export function ComponentFields({ design, component, form }: ComponentFieldsProps) {
  const options = (useWatch({ control: form.control, name: "options" }) ?? {}) as Record<string, unknown>;
  const errors = form.formState.errors;
  const id = (key: string) => `${component.id}-${key}`;
  const set = (key: string, value: unknown) => form.setValue(`options.${key}`, value, { shouldValidate: true, shouldDirty: true });
  const errorOf = (key: string) => (errors.options as Record<string, { message?: string }> | undefined)?.[key];

  const field = (spec: TFieldSpec) => {
    if (spec.when && !spec.when(options)) return null;
    const value = options[spec.key];
    const hint = spec.hint ? <FieldDescription>{spec.hint}</FieldDescription> : null;
    switch (spec.type) {
      case "check":
        return (
          <Field key={spec.key} orientation="horizontal" className="sm:col-span-2 lg:col-span-3">
            <Checkbox id={id(spec.key)} checked={value === true} onCheckedChange={(checked) => set(spec.key, checked === true)} />
            <FieldContent>
              <FieldLabel htmlFor={id(spec.key)} className="font-normal">
                {spec.label}
              </FieldLabel>
              {hint}
            </FieldContent>
          </Field>
        );
      case "select":
        return (
          <Field key={spec.key}>
            <FieldLabel>{spec.label}</FieldLabel>
            <ConsoleSelect label={spec.label} value={String(value)} options={spec.options} onChange={(v) => set(spec.key, spec.numeric ? Number(v) : v)} />
            {hint}
          </Field>
        );
      case "ref": {
        const targets = design.components.filter((c) => c.id !== component.id && HAS_ADDRESS[c.kind]);
        const refOptions = [{ value: TEXT, label: "Text" }, ...targets.map((c) => ({ value: c.id, label: `${c.name}: its ${HAS_ADDRESS[c.kind]}` }))];
        return (
          <Field key={spec.key}>
            <FieldLabel>{spec.label}</FieldLabel>
            <ConsoleSelect label={spec.label} value={typeof value === "string" ? value : TEXT} options={refOptions} onChange={(v) => set(spec.key, v === TEXT ? null : v)} />
            <FieldDescription>Another component&apos;s address, filled in by Terraform, or text.</FieldDescription>
          </Field>
        );
      }
      default: {
        const error = errorOf(spec.key);
        return (
          <Field key={spec.key} data-invalid={Boolean(error)}>
            <FieldLabel htmlFor={id(spec.key)}>
              {spec.label}
              {spec.type === "number" && spec.unit ? <span className="font-normal text-counter"> ({spec.unit})</span> : null}
              {spec.type === "text" && spec.optional ? <span className="font-normal text-counter"> - optional</span> : null}
            </FieldLabel>
            <Input
              id={id(spec.key)}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(error)}
              {...(spec.type === "number"
                ? { type: "number", inputMode: "numeric" as const, ...form.register(`options.${spec.key}`, { valueAsNumber: true }) }
                : { placeholder: spec.placeholder, ...form.register(`options.${spec.key}`) })}
            />
            {hint}
            <FieldError errors={[error]} />
          </Field>
        );
      }
    }
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor={id("name")}>Name</FieldLabel>
        <Input id={id("name")} autoComplete="off" spellCheck={false} aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldError errors={[errors.name]} />
      </Field>
      {FIELDS[component.kind].map(field)}
      {component.kind === "secret" ? <p className="self-end pb-1.5 text-sm text-muted-foreground sm:col-span-2">Its value is set after apply ({KIND_INFO.secret.service} console or CLI), never in the design.</p> : null}
    </div>
  );
}
