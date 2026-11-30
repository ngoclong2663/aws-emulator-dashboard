"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { RadioRow } from "@/components/console/RadioRow";
import { TagsField } from "@/components/console/TagsField";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useCreateParameterForm } from "../hooks/use-ssm-forms";
import { ValueField } from "./ValueField";

export const parameterHref = (name: string) => `/ssm/parameter?name=${encodeURIComponent(name)}`;

export function CreateParameterDialog({ variant = "primary" }: { variant?: "primary" | "normal" }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, handleSubmit, isSubmitting, errors } = useCreateParameterForm((name) => {
    setOpen(false);
    toast.success(`Created parameter ${name}`);
    router.push(parameterHref(name));
  });
  const [type, tier, value, tags] = useWatch({ control: form.control, name: ["type", "tier", "value", "tags"] });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger render={<ConsoleButton variant={variant} />}>Create parameter</DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Create parameter</DialogTitle>
            <DialogDescription>The type can&apos;t change later.</DialogDescription>
          </DialogHeader>

          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="parameter-name">Name</FieldLabel>
            <Input id="parameter-name" autoComplete="off" spellCheck={false} placeholder="/my-app/dev/db-url" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
            <FieldDescription>Use / to build a path your app can read in one call.</FieldDescription>
            <FieldError errors={[errors.name]} />
          </Field>

          <Field>
            <FieldLabel htmlFor="parameter-description">
              Description <span className="font-normal text-counter">- optional</span>
            </FieldLabel>
            <Input id="parameter-description" autoComplete="off" {...form.register("description")} />
            <FieldError errors={[errors.description]} />
          </Field>

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Type</p>
            <RadioRow
              label="Type"
              value={type ?? "String"}
              onChange={(v) => form.setValue("type", v)}
              options={[
                { value: "String", label: "String", hint: "Any text" },
                { value: "StringList", label: "StringList", hint: "Comma-separated" },
                { value: "SecureString", label: "SecureString", hint: "Encrypted with the default key" },
              ]}
            />
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Tier</p>
            <RadioRow
              label="Tier"
              value={tier ?? "Standard"}
              onChange={(v) => {
                form.setValue("tier", v);
                // The size limit depends on the tier.
                if (errors.value) void form.trigger("value");
              }}
              options={[
                { value: "Standard", label: "Standard", hint: "Up to 4 KB" },
                { value: "Advanced", label: "Advanced", hint: "Up to 8 KB, can't go back to Standard" },
              ]}
            />
          </div>

          <ValueField id="parameter-value" value={value ?? ""} tier={tier ?? "Standard"} error={errors.value} registration={form.register("value")} />

          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">
              Tags <span className="font-normal text-counter">- optional</span>
            </p>
            <TagsField tags={tags ?? []} onChange={(next) => form.setValue("tags", next)} />
            {errors.tags ? <FieldError>Every tag needs a key (up to 128 characters).</FieldError> : null}
          </div>

          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={() => setOpen(false)}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create parameter"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
