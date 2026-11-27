"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiClientError } from "@/lib/api-client";

import { useDeleteTable } from "../hooks/use-tables";

const CONFIRM = "confirm";

type DeleteTableDialogProps = {
  table: string | null;
  status?: string;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

export function DeleteTableDialog({ table, status, onOpenChange, onDeleted }: DeleteTableDialogProps) {
  const [typed, setTyped] = useState("");
  const mutation = useDeleteTable();
  const busy = status !== undefined && status !== "ACTIVE";

  const close = (open: boolean) => {
    if (!open) setTyped("");
    onOpenChange(open);
  };

  const onDelete = async () => {
    if (!table) return;
    try {
      await mutation.mutateAsync(table);
      toast.success(`Deleting table ${table}`);
      close(false);
      onDeleted?.();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "The table could not be deleted");
    }
  };

  return (
    <Dialog open={table !== null} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Delete table</DialogTitle>
          <DialogDescription>
            Deletes <span className="font-bold text-foreground">{table}</span> and all its items and indexes. There is no undo.
          </DialogDescription>
        </DialogHeader>
        {busy ? (
          <ConsoleAlert type="warning" title={`The table is ${status?.toLowerCase()}`}>
            The emulator refuses to delete a table until it is active again, usually within a few seconds.
          </ConsoleAlert>
        ) : null}
        <Field>
          <FieldLabel htmlFor="confirm-table">
            To confirm deletion, enter <span className="font-mono">{CONFIRM}</span>
          </FieldLabel>
          <Input id="confirm-table" autoComplete="off" value={typed} placeholder={CONFIRM} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => close(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={typed !== CONFIRM || busy || mutation.isPending} onClick={onDelete}>
            {mutation.isPending ? "Deleting…" : "Delete"}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
