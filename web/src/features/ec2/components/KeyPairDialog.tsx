"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";

import { RadioRow } from "@/components/console/RadioRow";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FormDialog } from "@/features/vpc/components/FormDialog";
import { errorMessage } from "@/lib/form-errors";

import { useCreateKeyPair } from "../hooks/use-ec2";
import { createKeyPairSchema, type TCreateKeyPairBody } from "../schemas/ec2-schemas";

/** Saves the private key as a file straight away, so it is never shown or kept on the page. */
function download(name: string, material: string) {
  const url = URL.createObjectURL(new Blob([material], { type: "application/x-pem-file" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name.replace(/[^A-Za-z0-9._-]+/g, "-")}.pem`;
  link.click();
  URL.revokeObjectURL(url);
}

export function KeyPairDialog({ onClose, onCreated }: { onClose: () => void; onCreated?: (name: string) => void }) {
  const create = useCreateKeyPair();
  const form = useForm<z.input<typeof createKeyPairSchema>, unknown, TCreateKeyPairBody>({
    resolver: zodResolver(createKeyPairSchema),
    defaultValues: { name: "", type: "rsa" },
  });
  const type = useWatch({ control: form.control, name: "type" });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (values) => {
    try {
      const { name, material } = await create.mutateAsync(values);
      download(name, material);
      create.reset();
      toast.success(`Created ${name} and downloaded its private key`);
      onCreated?.(name);
      onClose();
    } catch (err) {
      form.setError("name", { message: errorMessage(err, "The key pair could not be created") });
    }
  });
  return (
    <FormDialog
      title="Create key pair"
      description="The private key downloads once, as a .pem file. It can't be downloaded again."
      submitLabel="Create and download"
      pending={isSubmitting}
      // The launch form can hold this dialog: its submit must not reach that form.
      onSubmit={(e) => {
        e.stopPropagation();
        void submit(e);
      }}
      onClose={onClose}
    >
      <Field data-invalid={Boolean(errors.name)}>
        <FieldLabel htmlFor="key-name">Name</FieldLabel>
        <Input id="key-name" autoComplete="off" spellCheck={false} aria-invalid={Boolean(errors.name)} {...form.register("name")} />
        <FieldDescription>Nothing listens for SSH in the emulator: the key is only recorded.</FieldDescription>
        <FieldError errors={[errors.name]} />
      </Field>
      <RadioRow
        label="Type"
        value={type ?? "rsa"}
        onChange={(v) => form.setValue("type", v)}
        options={[
          { value: "rsa", label: "RSA" },
          { value: "ed25519", label: "ED25519" },
        ]}
      />
    </FormDialog>
  );
}
