"use client";

import { useState } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FormDialog } from "@/components/console/FormDialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Refused, TextField } from "@/features/apigateway/components/parts";
import { useDialogSave } from "@/features/apigateway/hooks/use-dialog-save";

import { usePutRule } from "../hooks/use-config";
import { MANAGED_RULES, ruleOf, typeLabel } from "../lib/rules";
import { ruleSchema } from "../schemas/config-schemas";
import type { TRule } from "../types";
import { Toggle } from "./parts";

const err = (message: string | undefined) => (message ? [{ message }] : []);

type RuleDialogProps = { rule: TRule | null; onClose: () => void; onSaved: (name: string) => void };

/** Add a managed rule, or change an existing rule's parameters and scope. */
export function RuleDialog({ rule, onClose, onSaved }: RuleDialogProps) {
  const put = usePutRule();
  const f = useDialogSave(put, "Config refused the rule");
  const [name, setName] = useState(rule?.name ?? "");
  const [identifier, setIdentifier] = useState(rule?.identifier ?? MANAGED_RULES[0].id);
  const [params, setParams] = useState<Record<string, string>>(Object.fromEntries((rule?.params ?? []).map((p) => [p.key, p.value])));
  const [types, setTypes] = useState<string[]>(rule?.scopeTypes ?? []);
  const managed = ruleOf(identifier);
  const pick = (id: string) => {
    setIdentifier(id);
    setParams({});
    setTypes(ruleOf(id)?.scopeChoices ? (ruleOf(id)?.types ?? []) : []);
    if (!rule && !name) setName(id.toLowerCase().replace(/_/g, "-"));
  };
  return (
    <FormDialog
      title={rule ? `Edit ${rule.name}` : "Add rule"}
      description="A managed rule checks each resource in its scope and marks it compliant or noncompliant. It evaluates when a resource changes, and when you ask."
      submitLabel={rule ? "Save" : "Add rule"}
      pending={f.pending}
      onClose={onClose}
      onSubmit={(ev) => {
        ev.preventDefault();
        const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v.trim() !== ""));
        f.save(ruleSchema, { name, identifier, params: clean, types: managed?.scopeChoices ? types : [] }, { toast: (r) => (rule ? `Rule ${r.name} saved` : `Rule ${r.name} added`), then: (r) => (onSaved(r.name), onClose()) });
      }}
    >
      <Refused problem={f.problem} title="Not saved" />
      <Field data-invalid={Boolean(f.issues.identifier)}>
        <FieldLabel>Managed rule</FieldLabel>
        {rule ? (
          <p className="font-mono text-[13px]">{identifier}</p>
        ) : (
          <ConsoleSelect label="Managed rule" value={identifier} onChange={pick} options={MANAGED_RULES.map((r) => ({ value: r.id, label: r.answers ? r.label : `${r.label} (no answer in the emulator)` }))} />
        )}
        <FieldDescription>{managed ? `${managed.description}${managed.types.length ? ` Checks: ${managed.types.map(typeLabel).join(", ")}.` : " Checks the account."}` : ""}</FieldDescription>
        <FieldError errors={err(f.issues.identifier)} />
      </Field>
      {managed && !managed.answers ? (
        <ConsoleAlert type="info" title="The emulator doesn't answer this rule">
          Config accepts it, but every result stays at Insufficient data. On AWS it would check {managed.types.length ? managed.types.map(typeLabel).join(", ").toLowerCase() : "the account"}.
        </ConsoleAlert>
      ) : null}
      {rule ? null : <TextField id="rule-name" label="Name" value={name} onChange={setName} issue={f.issues.name} hint="Up to 128 letters, numbers, periods, underscores and dashes. It can't change later." />}
      {managed?.params.map((p) => (
        <TextField
          key={p.key}
          id={`rule-${p.key}`}
          label={p.label}
          value={params[p.key] ?? ""}
          onChange={(v) => setParams({ ...params, [p.key]: v })}
          issue={f.issues[`params.${p.key}`]}
          hint={p.hint || undefined}
        />
      ))}
      {managed?.scopeChoices ? (
        <Field data-invalid={Boolean(f.issues.types)}>
          <FieldLabel>Resources it checks</FieldLabel>
          <div role="group" aria-label="Resources it checks" className="flex flex-col gap-1.5">
            {managed.scopeChoices.map((t) => (
              <Toggle key={t} checked={types.includes(t)} onChange={(on) => setTypes(on ? [...types, t] : types.filter((x) => x !== t))} label={typeLabel(t)} />
            ))}
          </div>
          <FieldDescription>None picked means S3 buckets only.</FieldDescription>
          <FieldError errors={err(f.issues.types)} />
        </Field>
      ) : null}
    </FormDialog>
  );
}
