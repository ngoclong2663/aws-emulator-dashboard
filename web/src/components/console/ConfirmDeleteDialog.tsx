"use client";

import { useState } from "react";
import type { ReactNode } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type ConfirmDeleteDialogProps = {
  open: boolean;
  title: string;
  description: ReactNode;
  /** The text the user must type, usually the resource name. */
  confirmText: string;
  pending: boolean;
  onConfirm: () => void;
  /** The action's name; "Delete" unless it is something else, such as "Terminate". */
  action?: string;
  pendingText?: string;
  onOpenChange: (open: boolean) => void;
};

export function ConfirmDeleteDialog({ open, title, description, confirmText, pending, onConfirm, onOpenChange, action = "Delete", pendingText = "Deleting…" }: ConfirmDeleteDialogProps) {
  const [typed, setTyped] = useState("");
  const close = (next: boolean) => {
    if (!next) setTyped("");
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor="confirm-delete">
            To confirm, enter <span className="font-mono">{confirmText}</span>
          </FieldLabel>
          <Input id="confirm-delete" autoComplete="off" spellCheck={false} value={typed} placeholder={confirmText} onChange={(e) => setTyped(e.target.value)} />
        </Field>
        <DialogFooter className="bg-transparent">
          <ConsoleButton variant="link" onClick={() => close(false)}>
            Cancel
          </ConsoleButton>
          <ConsoleButton variant="primary" disabled={typed !== confirmText || pending} onClick={onConfirm}>
            {pending ? pendingText : action}
          </ConsoleButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
