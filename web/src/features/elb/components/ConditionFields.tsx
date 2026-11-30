"use client";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ConsoleSelect";
import { FieldDescription, FieldError } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

import { CASE_DIFFERS, CONDITION_FIELDS, newCondition, type TConditionForm } from "../lib/rule-form";
import { MAX_VALUES } from "../schemas/rule-schemas";

/** Headers and query strings may repeat; AWS allows one of each of the others. */
const REPEATS = ["http-header", "query-string"];

type ConditionFieldsProps = { value: TConditionForm[]; onChange: (value: TConditionForm[]) => void; errors: Record<number, string>; error?: string };

export function ConditionFields({ value, onChange, errors, error }: ConditionFieldsProps) {
  const set = (key: number, patch: Partial<TConditionForm>) => onChange(value.map((c) => (c.key === key ? { ...c, ...patch } : c)));
  const free = (own?: string) => CONDITION_FIELDS.filter((f) => f.value === own || REPEATS.includes(f.value) || !value.some((c) => c.field === f.value));
  return (
    <div className="flex flex-col items-start gap-3">
      {value.map((c, i) => {
        const kind = CONDITION_FIELDS.find((f) => f.value === c.field);
        return (
          <div key={c.key} role="group" aria-label={`Condition ${i + 1}`} className="flex w-full flex-col gap-2 rounded-lg border border-border p-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
              <ConsoleSelect label={`Condition ${i + 1} type`} value={c.field} options={free(c.field)} onChange={(field) => set(c.key, { field })} />
              <ConsoleButton type="button" aria-label={`Remove condition ${i + 1}`} disabled={value.length === 1} onClick={() => onChange(value.filter((x) => x.key !== c.key))}>
                Remove
              </ConsoleButton>
            </div>
            {c.field === "http-header" ? (
              <Input aria-label={`Header name of condition ${i + 1}`} autoComplete="off" spellCheck={false} placeholder="User-Agent" value={c.header} onChange={(e) => set(c.key, { header: e.target.value })} />
            ) : null}
            <Textarea
              aria-label={`Values of condition ${i + 1}`}
              rows={2}
              spellCheck={false}
              placeholder={kind?.example}
              className="border-control font-mono text-[13px]"
              value={c.text}
              onChange={(e) => set(c.key, { text: e.target.value })}
            />
            {CASE_DIFFERS.includes(c.field) ? <FieldDescription>AWS ignores case here. The emulator doesn&apos;t, so test with the same case.</FieldDescription> : null}
            {errors[c.key] ? <FieldError>{errors[c.key]}</FieldError> : null}
          </div>
        );
      })}
      <FieldDescription>
        One value per line: any of them may match, and every condition must. At most {MAX_VALUES} values in all. * stands for any text and ? for one character, except in methods and IP ranges.
      </FieldDescription>
      <ConsoleButton type="button" disabled={value.length >= MAX_VALUES} onClick={() => onChange([...value, newCondition(free()[0].value)])}>
        Add condition
      </ConsoleButton>
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
