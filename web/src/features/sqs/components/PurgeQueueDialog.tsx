"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ApiClientError } from "@/lib/api-client";

const CONFIRM = "purge";

type PurgeQueueDialogProps = {
  queue: string | null;
  onOpenChange: (open: boolean) => void;
  purge: (name: string) => Promise<unknown>;
  pending: boolean;
};

export function PurgeQueueDialog({ queue, onOpenChange, purge, pending }: PurgeQueueDialogProps) {
  const [typed, setTyped] = useState("");
  const close = (open: boolean) => {
    if (!open) setTyped("");
    onOpenChange(open);
  };
  const onPurge = async () => {
    if (!queue) return;
    try {
      await purge(queue);
      toast.success(`Purged ${queue}`);
      close(false);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "The queue could not be purged");
    }
  };
  return (
    <Dialog open={queue !== null} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">Purge queue</DialogTitle>
          <DialogDescription>
            Deletes every message in <span className="font-bold text-foreground">{queue}</span>, including messages in flight. A queue can be purged once every 60 seconds.
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="confirm-purge">
            To confirm, enter <span className="font-mono">{CONFIRM}</span>
          </FieldLabel>
          <Input id="confirm-purge" autoComplete="off" value={typed} placeholder={CONFIRM} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => close(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={typed !== CONFIRM || pending} onClick={onPurge}>
            {pending ? "Purging…" : "Purge"}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
