"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { TagsField } from "@/components/console/TagsField";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorField, errorMessage } from "@/lib/form-errors";

import { useCreateSecret } from "../hooks/use-secrets";
import { useValueEditor } from "../hooks/use-value-editor";
import { createSecretSchema } from "../schemas/secrets-schemas";
import { ValueEditor } from "./ValueEditor";

export const secretHref = (name: string) => `/secrets/secret?id=${encodeURIComponent(name)}`;

// The value has its own editor, so it is validated there.
const formSchema = createSecretSchema.omit({ value: true });

/** Mounted only while open, so the typed value goes away with it. */
function CreateSecretForm({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const create = useCreateSecret();
  const editor = useValueEditor();
  const form = useForm({ resolver: zodResolver(formSchema), defaultValues: { name: "", description: "", tags: [] } });
  const tags = useWatch({ control: form.control, name: "tags" });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(
    async (values) => {
      const value = editor.read();
      if (value === null) return;
      try {
        const { name } = await create.mutateAsync({ ...values, value });
        toast.success(`Created secret ${name}`);
        onClose();
        router.push(secretHref(name));
      } catch (err) {
        const message = errorMessage(err, "The secret could not be created");
        if (errorField(err) === "value") editor.setError(message);
        else form.setError("name", { message });
      }
    },
    () => void editor.read(),
  );

  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-5" noValidate>
      <DialogHeader>
        <DialogTitle className="text-xl font-bold">Store a new secret</DialogTitle>
        <DialogDescription>The first version is labelled AWSCURRENT.</DialogDescription>
      </DialogHeader>
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="secret-name">Name</FieldLabel>
        <Input id="secret-name" autoComplete="off" spellCheck={false} placeholder="my-app/dev/db" aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldDescription>Letters, digits and / _ + = . @ ! -</FieldDescription>
        <FieldError errors={[errors.name]} />
      </Field>
      <ValueEditor editor={editor} />
      <Field>
        <FieldLabel htmlFor="secret-description">
          Description <span className="font-normal text-counter">- optional</span>
        </FieldLabel>
        <Input id="secret-description" autoComplete="off" {...form.register("description")} />
        <FieldError errors={[errors.description]} />
      </Field>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">
          Tags <span className="font-normal text-counter">- optional</span>
        </p>
        <TagsField tags={tags ?? []} onChange={(next) => form.setValue("tags", next)} />
        {errors.tags ? <FieldError>Every tag needs a key (up to 128 characters).</FieldError> : null}
      </div>
      <DialogFooter className="bg-transparent">
        <ConsoleButton type="button" variant="link" onClick={onClose}>
          Cancel
        </ConsoleButton>
        <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? "Storing…" : "Store secret"}
        </ConsoleButton>
      </DialogFooter>
    </form>
  );
}

export function CreateSecretDialog({ variant = "primary" }: { variant?: "primary" | "normal" }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<ConsoleButton variant={variant} />}>Store a new secret</DialogTrigger>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        {open ? <CreateSecretForm onClose={() => setOpen(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}
