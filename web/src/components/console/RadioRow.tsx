"use client";

import { useId } from "react";

type RadioRowProps<TValue extends string> = {
  label: string;
  value: TValue;
  options: { value: TValue; label: string; hint?: string }[];
  onChange: (value: TValue) => void;
};

/** A row of Cloudscape radio buttons with optional hints. */
export function RadioRow<TValue extends string>({ label, value, options, onChange }: RadioRowProps<TValue>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-x-6 gap-y-2">
      {options.map((o) => (
        <label key={o.value} className="flex cursor-pointer items-start gap-2">
          <input type="radio" name={name} checked={o.value === value} onChange={() => onChange(o.value)} className="mt-0.5 size-4 accent-primary" />
          <span>
            <span className="block font-bold">{o.label}</span>
            {o.hint ? <span className="text-xs text-counter">{o.hint}</span> : null}
          </span>
        </label>
      ))}
    </div>
  );
}
