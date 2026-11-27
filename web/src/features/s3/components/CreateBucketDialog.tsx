"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useCreateBucketForm } from "../hooks/use-create-bucket-form";

export function CreateBucketDialog({ variant = "primary" }: { variant?: "primary" | "normal" }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { form, handleSubmit, isSubmitting, errors } = useCreateBucketForm((name) => {
    setOpen(false);
    toast.success(`Created ${name}`);
    router.push(`/s3/${encodeURIComponent(name)}`);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger render={<ConsoleButton variant={variant} />}>Create bucket</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Create bucket</DialogTitle>
            <DialogDescription>In the emulator&apos;s single account, 000000000000. It lasts until the emulator stops.</DialogDescription>
          </DialogHeader>
          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="bucket-name">Bucket name</FieldLabel>
            <Input
              id="bucket-name"
              autoComplete="off"
              spellCheck={false}
              placeholder="my-app-assets"
              aria-invalid={Boolean(errors.name)}
              aria-describedby="bucket-name-rules"
              {...form.register("name")}
            />
            <FieldDescription id="bucket-name-rules">
              3–63 characters: lowercase letters, digits, dots and hyphens.
            </FieldDescription>
            <FieldError errors={[errors.name]} />
          </Field>
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={() => setOpen(false)}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create bucket"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
