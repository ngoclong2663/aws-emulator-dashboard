"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { TagsField } from "@/components/console/TagsField";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";

import { usePutValue, useUpdateSecret } from "../hooks/use-secrets";
import { useValueEditor } from "../hooks/use-value-editor";
import { updateSecretSchema } from "../schemas/secrets-schemas";
import type { TSecretDetails } from "../types";
import { ValueEditor } from "./ValueEditor";

/** Mounted only while open, with the current text (if any) already retrieved. */
export function NewValueDialog({ id, current, onClose, onSaved }: { id: string; current?: string; onClose: () => void; onSaved: () => void }) {
  const editor = useValueEditor(current);
  const put = usePutValue(id);
  const submit = async () => {
    const value = editor.read();
    if (value === null) return;
    try {
      await put.mutateAsync(value);
      toast.success("Stored a new version");
      onSaved();
      onClose();
    } catch (err) {
      editor.setError(errorMessage(err, "The value could not be stored"));
    }
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <form
          className="flex min-w-0 flex-col gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Edit secret value</DialogTitle>
            <DialogDescription>The new value becomes AWSCURRENT. The one it replaces becomes AWSPREVIOUS.</DialogDescription>
          </DialogHeader>
          <ValueEditor editor={editor} />
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={onClose}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={put.isPending}>
              {put.isPending ? "Saving…" : "Save new version"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Description and tags. */
export function EditDetailsDialog({ secret, onClose }: { secret: TSecretDetails; onClose: () => void }) {
  const [description, setDescription] = useState(secret.description ?? "");
  const [tags, setTags] = useState(secret.tags);
  const [error, setError] = useState<string | null>(null);
  const update = useUpdateSecret(secret.name);
  const submit = async () => {
    const parsed = updateSecretSchema.safeParse({ description, tags });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the values");
    try {
      await update.mutateAsync(parsed.data);
      toast.success("Saved the details");
      onClose();
    } catch (err) {
      setError(errorMessage(err, "The details could not be saved"));
    }
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <form
          className="flex min-w-0 flex-col gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Edit description and tags</DialogTitle>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="details-description">Description</FieldLabel>
            <Input id="details-description" autoComplete="off" value={description} onChange={(e) => setDescription(e.target.value)} />
          </Field>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Tags</p>
            <TagsField tags={tags} onChange={setTags} />
          </div>
          {error ? <FieldError>{error}</FieldError> : null}
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={onClose}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save changes"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
