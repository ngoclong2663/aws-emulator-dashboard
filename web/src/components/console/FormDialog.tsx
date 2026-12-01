"use client";

import type { FormEventHandler, ReactNode } from "react";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type FormDialogProps = {
  title: string;
  description?: ReactNode;
  submitLabel: string;
  pending: boolean;
  /** Something the form needs is still missing. */
  blocked?: boolean;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onClose: () => void;
  children: ReactNode;
};

/** Mounted only while open, so every opening starts from fresh values. */
export function FormDialog({ title, description, submitLabel, pending, blocked = false, onSubmit, onClose, children }: FormDialogProps) {
  return (
    <Dialog open onOpenChange={(next) => !next && !pending && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          {children}
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" disabled={pending} onClick={onClose}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={pending || blocked}>
              {pending ? "Working…" : submitLabel}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
