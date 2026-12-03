"use client";

import { useWatch } from "react-hook-form";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useDesignSettingsForm } from "../hooks/use-design-settings-form";
import type { TDesign } from "../model/design";
import { REGION_OPTIONS } from "../schemas/designer-schemas";

type DesignSettingsProps = { design: TDesign; onRenamed: (name: string) => void };

export function DesignSettings({ design, onRenamed }: DesignSettingsProps) {
  const { form, saveName, chooseRegion, errors } = useDesignSettingsForm(design, onRenamed);
  const region = useWatch({ control: form.control, name: "region" });
  return (
    <ConsoleContainer title="Design settings">
      <form
        className="grid gap-4 sm:grid-cols-2 lg:max-w-3xl"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void saveName();
        }}
      >
        <Field data-invalid={Boolean(errors.name)}>
          <FieldLabel htmlFor="design-settings-name">Name</FieldLabel>
          <Input id="design-settings-name" autoComplete="off" spellCheck={false} aria-invalid={Boolean(errors.name)} {...form.register("name", { onBlur: () => void saveName() })} />
          <FieldDescription>The Project tag on everything it makes.</FieldDescription>
          <FieldError errors={[errors.name]} />
        </Field>
        <Field>
          <FieldLabel>Region</FieldLabel>
          <ConsoleSelect label="Region" value={region} options={REGION_OPTIONS} onChange={chooseRegion} />
          <FieldDescription>On AWS. The emulator answers in any region.</FieldDescription>
        </Field>
      </form>
    </ConsoleContainer>
  );
}
