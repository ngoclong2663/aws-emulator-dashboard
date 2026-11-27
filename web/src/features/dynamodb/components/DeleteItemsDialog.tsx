"use client";

import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import { useDeleteItems } from "../hooks/use-item-mutations";
import type { TItem } from "../types";

type DeleteItemsDialogProps = {
  table: string;
  keys: TItem[] | null;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
};

export function DeleteItemsDialog({ table, keys, onOpenChange, onDeleted }: DeleteItemsDialogProps) {
  const mutation = useDeleteItems(table);

  const onDelete = async () => {
    if (!keys) return;
    try {
      const { deleted } = await mutation.mutateAsync(keys);
      toast.success(`Deleted ${pluralize(deleted, "item")}`);
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Delete failed");
    }
  };

  return (
    <Dialog open={keys !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Delete items</DialogTitle>
          <DialogDescription>
            Delete {pluralize(keys?.length ?? 0, "item")} from <span className="font-bold text-foreground">{table}</span>? There is no undo.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => onOpenChange(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={mutation.isPending} onClick={onDelete}>
            {mutation.isPending ? "Deleting…" : "Delete"}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
