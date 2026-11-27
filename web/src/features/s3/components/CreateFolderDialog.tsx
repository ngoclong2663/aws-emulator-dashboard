"use client";

import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useCreateFolderForm } from "../hooks/use-create-folder-form";

type CreateFolderDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  bucket: string;
  prefix: string;
};

export function CreateFolderDialog({ open, onOpenChange, bucket, prefix }: CreateFolderDialogProps) {
  const { form, handleSubmit, isSubmitting, errors } = useCreateFolderForm(bucket, prefix, (key) => {
    toast.success(`Created ${key}`);
    onOpenChange(false);
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) form.reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} className="flex flex-col gap-6" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Create folder</DialogTitle>
            <DialogDescription>
              In <span className="font-mono text-foreground">{bucket}/{prefix}</span>
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="folder-name">Folder name</FieldLabel>
            <Input
              id="folder-name"
              className="font-mono"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(errors.name)}
              aria-describedby="folder-name-hint"
              {...form.register("name")}
            />
            <FieldDescription id="folder-name-hint">S3 has no real folders: this writes an empty object whose key ends in /.</FieldDescription>
            <FieldError errors={[errors.name]} />
          </Field>
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={() => onOpenChange(false)}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Create folder"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
