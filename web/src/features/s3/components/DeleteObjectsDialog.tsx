"use client";

import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ApiClientError } from "@/lib/api-client";
import { pluralize } from "@/lib/format";

import { useDeleteObjects } from "../hooks/use-object-mutations";

export type TDeleteTarget = { keys: string[]; prefixes: string[] };

type DeleteObjectsDialogProps = {
  bucket: string;
  target: TDeleteTarget | null;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
};

function describe(target: TDeleteTarget): string {
  const parts: string[] = [];
  if (target.keys.length) parts.push(pluralize(target.keys.length, "object"));
  if (target.prefixes.length) parts.push(`${pluralize(target.prefixes.length, "folder")} and everything in them`);
  return parts.join(" and ");
}

export function DeleteObjectsDialog({ bucket, target, onOpenChange, onDeleted }: DeleteObjectsDialogProps) {
  const mutation = useDeleteObjects(bucket);
  const single = target && target.keys.length + target.prefixes.length === 1 ? (target.keys[0] ?? target.prefixes[0]) : null;

  const onDelete = async () => {
    if (!target) return;
    try {
      const result = await mutation.mutateAsync(target);
      if (result.errors.length) toast.error(`${pluralize(result.errors.length, "object")} could not be deleted`);
      else toast.success(`Deleted ${pluralize(result.deleted, "object")}`);
      onOpenChange(false);
      onDeleted?.();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Delete failed");
    }
  };

  return (
    <AlertDialog open={target !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{single ? <>Delete <span className="font-mono">{single}</span>?</> : `Delete ${target ? describe(target) : ""}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {target ? `This removes ${describe(target)} from ${bucket}. In a versioned bucket it adds delete markers instead.` : null}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="ghost" className="font-bold text-link">Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-button px-4 font-bold text-button-ink hover:bg-button-hover hover:text-button-ink" disabled={mutation.isPending} onClick={onDelete}>
            {mutation.isPending ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
