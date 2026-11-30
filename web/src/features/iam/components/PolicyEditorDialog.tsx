"use client";

import { useState } from "react";

import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { errorField, errorMessage } from "@/lib/form-errors";

import { POLICY_TEMPLATE } from "../lib/policy-text";
import { inlinePolicySchema, policyVersionSchema } from "../schemas/iam-schemas";

type PolicyEditorDialogProps = {
  title: string;
  description: string;
  submitLabel: string;
  /** Undefined: the dialog has no name field (a managed policy keeps its name). */
  name?: { value: string; locked: boolean };
  document?: string;
  onSave: (input: { name: string; document: string }) => Promise<unknown>;
  onClose: () => void;
};

/** Edits a policy document as JSON. Mounted only while open. */
export function PolicyEditorDialog({ title, description, submitLabel, name, document: initial = POLICY_TEMPLATE, onSave, onClose }: PolicyEditorDialogProps) {
  const [policyName, setPolicyName] = useState(name?.value ?? "");
  const [text, setText] = useState(initial);
  const [errors, setErrors] = useState<{ name?: string; document?: string }>({});
  const [pending, setPending] = useState(false);

  const submit = async () => {
    const parsed = name ? inlinePolicySchema.safeParse({ name: policyName, document: text }) : policyVersionSchema.safeParse({ document: text });
    if (!parsed.success) {
      const issue = (field: string) => parsed.error.issues.find((i) => i.path[0] === field)?.message;
      return setErrors({ name: issue("name"), document: issue("document") });
    }
    setErrors({});
    setPending(true);
    try {
      await onSave({ name: policyName.trim(), document: text });
      onClose();
    } catch (err) {
      const message = errorMessage(err, "The policy could not be saved");
      setErrors(errorField(err) === "name" ? { name: message } : { document: message });
      setPending(false);
    }
  };

  return (
    <FormDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      pending={pending}
      onClose={onClose}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {name ? (
        <Field data-invalid={Boolean(errors.name)}>
          <FieldLabel htmlFor="inline-name">Policy name</FieldLabel>
          <Input id="inline-name" autoComplete="off" spellCheck={false} value={policyName} disabled={name.locked} onChange={(e) => setPolicyName(e.target.value)} />
          {name.locked ? <FieldDescription>To rename it, create another and delete this one.</FieldDescription> : null}
          {errors.name ? <FieldError>{errors.name}</FieldError> : null}
        </Field>
      ) : null}
      <Field data-invalid={Boolean(errors.document)}>
        <FieldLabel htmlFor="policy-text">Policy document (JSON)</FieldLabel>
        <Textarea id="policy-text" spellCheck={false} className="h-72 resize-y rounded-lg border-control font-mono text-[13px] leading-5" value={text} onChange={(e) => setText(e.target.value)} />
        {errors.document ? <FieldError>{errors.document}</FieldError> : null}
      </Field>
    </FormDialog>
  );
}
