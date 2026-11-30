"use client";

import { useState } from "react";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { RadioRow } from "@/components/console/RadioRow";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/form-errors";
import { formatDateTime } from "@/lib/format";

import { useDeleteSecret } from "../hooks/use-secrets";

type DeleteSecretDialogProps = { name: string; onClose: () => void; onDeleted: (forced: boolean) => void };

/** Schedules a deletion (recoverable), or deletes at once after the name is typed. */
export function DeleteSecretDialog({ name, onClose, onDeleted }: DeleteSecretDialogProps) {
  const [mode, setMode] = useState<"window" | "force">("window");
  const [days, setDays] = useState("30");
  const [typed, setTyped] = useState("");
  const del = useDeleteSecret();
  const windowDays = Number(days);
  const daysOk = Number.isInteger(windowDays) && windowDays >= 7 && windowDays <= 30;
  const ready = mode === "force" ? typed === name : daysOk;

  const submit = async () => {
    const force = mode === "force";
    try {
      const { deletionDate } = await del.mutateAsync({ id: name, body: { force, recoveryWindowDays: force ? 30 : windowDays } });
      toast.success(force ? `Deleted secret ${name}` : `${name} will be deleted after ${formatDateTime(deletionDate) ?? "the recovery window"}`);
      onDeleted(force);
      onClose();
    } catch (err) {
      toast.error(errorMessage(err, "The secret could not be deleted"));
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <form
          className="flex min-w-0 flex-col gap-5"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (ready) void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Delete secret</DialogTitle>
            <DialogDescription>
              Apps can&apos;t read <span className="font-mono break-all">{name}</span> from now on.
            </DialogDescription>
          </DialogHeader>
          <RadioRow
            label="How to delete"
            value={mode}
            onChange={setMode}
            options={[
              { value: "window", label: "Schedule deletion", hint: "You can restore it until then" },
              { value: "force", label: "Delete now", hint: "There is no undo" },
            ]}
          />
          {mode === "window" ? (
            <Field data-invalid={!daysOk}>
              <FieldLabel htmlFor="recovery-days">Recovery window (days)</FieldLabel>
              <Input id="recovery-days" type="number" min={7} max={30} value={days} onChange={(e) => setDays(e.target.value)} />
              {daysOk ? <FieldDescription>The emulator forgets everything when it stops, sooner than this.</FieldDescription> : <FieldError>Enter 7 to 30 days</FieldError>}
            </Field>
          ) : (
            <Field>
              <FieldLabel htmlFor="confirm-force">
                To confirm, enter <span className="font-mono break-all">{name}</span>
              </FieldLabel>
              <Input id="confirm-force" autoComplete="off" spellCheck={false} value={typed} placeholder={name} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          )}
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={onClose}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={!ready || del.isPending}>
              {del.isPending ? "Deleting…" : mode === "force" ? "Delete now" : "Schedule deletion"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
