"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { errorMessage } from "@/lib/form-errors";

import { useVpcMutation } from "../hooks/use-vpc";

/** A name over its ID, or just the ID. */
export function NameAndId({ name, id }: { name: string | null; id: string }) {
  return (
    <span className="flex flex-col">
      {name ? <span className="font-bold">{name}</span> : null}
      <span className="font-mono text-[13px] text-interactive">{id}</span>
    </span>
  );
}

type TPending = { title: string; what: string; confirm: string; run: () => Promise<unknown> };

/** One confirmation dialog for a tab's deletes. */
export function useConfirmDelete() {
  const [pending, setPending] = useState<TPending | null>(null);
  const mutation = useVpcMutation((run: () => Promise<unknown>) => run());
  const dialog = (
    <ConfirmDeleteDialog
      key={pending?.confirm}
      open={pending !== null}
      title={pending?.title ?? ""}
      description={<>Deletes {pending?.what}. There is no undo.</>}
      confirmText={pending?.confirm ?? ""}
      pending={mutation.isPending}
      onOpenChange={(open) => !open && setPending(null)}
      onConfirm={async () => {
        if (!pending) return;
        try {
          await mutation.mutateAsync(pending.run);
          toast.success(`Deleted ${pending.what}`);
          setPending(null);
        } catch (err) {
          toast.error(errorMessage(err, "It could not be deleted"));
        }
      }}
    />
  );
  return { ask: setPending, dialog };
}
