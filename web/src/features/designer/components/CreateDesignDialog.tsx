"use client";

import { useWatch } from "react-hook-form";

import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useCreateDesignForm } from "../hooks/use-create-design-form";
import { TEMPLATES } from "../model/templates";
import { REGION_OPTIONS, TEMPLATE_OPTIONS } from "../schemas/designer-schemas";

type CreateDesignDialogProps = { onCreated: (name: string) => void; onClose: () => void };

export function CreateDesignDialog({ onCreated, onClose }: CreateDesignDialogProps) {
  const { form, handleSubmit, errors } = useCreateDesignForm(onCreated);
  const region = useWatch({ control: form.control, name: "region" });
  const template = useWatch({ control: form.control, name: "template" });
  return (
    <FormDialog title="Create design" description="Saved in this browser. Download it as a file to keep or share it." submitLabel="Create design" pending={false} onSubmit={handleSubmit} onClose={onClose}>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="design-name">Name</FieldLabel>
        <Input id="design-name" autoComplete="off" spellCheck={false} placeholder="shop" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldDescription>Becomes the Project tag and the start of every resource&apos;s name. Lowercase letters, digits and dashes.</FieldDescription>
        <FieldError errors={[errors.name]} />
      </Field>
      <Field>
        <FieldLabel>Region</FieldLabel>
        <ConsoleSelect label="Region" value={region} options={REGION_OPTIONS} onChange={(v) => form.setValue("region", v)} />
        <FieldDescription>Where it would run on AWS, and whose prices the cost uses.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Start from</FieldLabel>
        <ConsoleSelect label="Start from" value={template} options={TEMPLATE_OPTIONS} onChange={(v) => form.setValue("template", v)} />
        <FieldDescription>{TEMPLATES.find((t) => t.id === template)?.description ?? "No components: add them one by one."} Components are named after the design.</FieldDescription>
      </Field>
    </FormDialog>
  );
}
