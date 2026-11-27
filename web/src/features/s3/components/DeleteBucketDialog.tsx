"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import { useDeleteBucket } from "../hooks/use-bucket-mutations";

type DeleteBucketDialogProps = {
  bucket: string | null;
  objectCount: number;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

export function DeleteBucketDialog({ bucket, objectCount, onOpenChange, onDeleted }: DeleteBucketDialogProps) {
  const [typed, setTyped] = useState("");
  const [force, setForce] = useState(false);
  const mutation = useDeleteBucket();
  const hasObjects = objectCount > 0;

  const close = (open: boolean) => {
    if (!open) {
      setTyped("");
      setForce(false);
    }
    onOpenChange(open);
  };

  const onDelete = async () => {
    if (!bucket || typed !== bucket) return;
    try {
      await mutation.mutateAsync({ bucket, force: hasObjects && force });
      toast.success(`Deleted bucket ${bucket}`);
      close(false);
      onDeleted?.();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "The bucket could not be deleted");
    }
  };

  return (
    <Dialog open={bucket !== null} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Delete bucket</DialogTitle>
          <DialogDescription>Deleting a bucket can&apos;t be undone. Its name becomes free to use again.</DialogDescription>
        </DialogHeader>
        {hasObjects ? (
          <ConsoleAlert type="warning" title="This bucket is not empty">
            It holds {pluralize(objectCount, "object")}. Empty it first, or{" "}
            <label className="inline-flex items-center gap-1.5 font-bold">
              <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} className="size-4 accent-primary" />
              empty and delete it now
            </label>
          </ConsoleAlert>
        ) : null}
        <Field>
          <FieldLabel htmlFor="confirm-bucket">
            To confirm deletion, enter the name of the bucket
          </FieldLabel>
          <Input id="confirm-bucket" autoComplete="off" spellCheck={false} value={typed} placeholder={bucket ?? ""} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => close(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton
            variant="primary"
            disabled={typed !== bucket || (hasObjects && !force) || mutation.isPending}
            onClick={onDelete}
          >
            {mutation.isPending ? "Deleting…" : "Delete bucket"}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
