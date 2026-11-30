"use client";

import { useWatch } from "react-hook-form";
import { toast } from "sonner";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { RadioRow } from "@/components/console/RadioRow";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

import { useEditParameterForm } from "../hooks/use-ssm-forms";
import type { TParameterDetails } from "../types";
import { ValueField } from "./ValueField";

type EditParameterDialogProps = { parameter: TParameterDetails; currentValue: string; onClose: () => void };

/** Mounted only while open, with the current value already loaded. */
export function EditParameterDialog({ parameter, currentValue, onClose }: EditParameterDialogProps) {
  const currentTier = parameter.tier === "Advanced" ? "Advanced" : "Standard";
  const { form, handleSubmit, isSubmitting, errors } = useEditParameterForm(
    parameter.name,
    { value: currentValue, description: parameter.description ?? "", tier: currentTier },
    (version) => {
      toast.success(`Saved version ${version}`);
      onClose();
    },
  );
  const [value, tier] = useWatch({ control: form.control, name: ["value", "tier"] });

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <form onSubmit={handleSubmit} className="flex min-w-0 flex-col gap-5" noValidate>
          <DialogHeader>
            <DialogTitle className="text-xl font-bold">Edit parameter</DialogTitle>
            <DialogDescription>
              Saving creates version {parameter.version + 1} of <span className="font-mono break-all">{parameter.name}</span>.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="edit-description">
              Description <span className="font-normal text-counter">- optional</span>
            </FieldLabel>
            <Input id="edit-description" autoComplete="off" {...form.register("description")} />
            <FieldError errors={[errors.description]} />
          </Field>
          {currentTier === "Standard" ? (
            <RadioRow
              label="Tier"
              value={tier}
              onChange={(v) => {
                form.setValue("tier", v);
                // The size limit depends on the tier.
                if (errors.value) void form.trigger("value");
              }}
              options={[
                { value: "Standard", label: "Standard", hint: "Up to 4 KB" },
                { value: "Advanced", label: "Advanced", hint: "Up to 8 KB, can't go back to Standard" },
              ]}
            />
          ) : null}
          <ValueField id="edit-value" value={value} tier={tier} error={errors.value} registration={form.register("value")} />
          <DialogFooter className="bg-transparent">
            <ConsoleButton type="button" variant="link" onClick={onClose}>
              Cancel
            </ConsoleButton>
            <ConsoleButton type="submit" variant="primary" disabled={isSubmitting}>
              {isSubmitting ? "Saving…" : "Save changes"}
            </ConsoleButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
