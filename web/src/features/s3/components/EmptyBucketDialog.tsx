"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import { useEmptyBucket } from "../hooks/use-bucket-mutations";

const CONFIRM = "permanently delete";

type EmptyBucketDialogProps = {
  bucket: string | null;
  objectCount: number;
  onOpenChange: (open: boolean) => void;
};

/** Deletes every object and version but keeps the bucket, confirmed by typing a phrase. */
export function EmptyBucketDialog({ bucket, objectCount, onOpenChange }: EmptyBucketDialogProps) {
  const [typed, setTyped] = useState("");
  const mutation = useEmptyBucket();

  const close = (open: boolean) => {
    if (!open) setTyped("");
    onOpenChange(open);
  };

  const onEmpty = async () => {
    if (!bucket) return;
    try {
      const { deleted } = await mutation.mutateAsync(bucket);
      toast.success(`Emptied ${bucket}: deleted ${pluralize(deleted, "object version")}`);
      close(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "The bucket could not be emptied");
    }
  };

  return (
    <Dialog open={bucket !== null} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Empty bucket</DialogTitle>
          <DialogDescription>
            Deletes all {pluralize(objectCount, "object")} in <span className="font-bold text-foreground">{bucket}</span>, with every version and delete marker. The bucket stays. There is no undo.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="confirm-empty">
            To confirm, enter <span className="font-mono">{CONFIRM}</span>
          </FieldLabel>
          <Input id="confirm-empty" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={CONFIRM} />
        </Field>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => close(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={typed !== CONFIRM || mutation.isPending} onClick={onEmpty}>
            {mutation.isPending ? "Emptying…" : "Empty"}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
