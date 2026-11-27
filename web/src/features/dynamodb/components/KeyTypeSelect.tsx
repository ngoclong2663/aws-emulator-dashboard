"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const TYPES = [
  { value: "S", label: "String" },
  { value: "N", label: "Number" },
  { value: "B", label: "Binary" },
] as const;

type KeyTypeSelectProps = {
  value: "S" | "N" | "B";
  onChange: (value: "S" | "N" | "B") => void;
  label: string;
};

export function KeyTypeSelect({ value, onChange, label }: KeyTypeSelectProps) {
  return (
    <Select items={TYPES} value={value} onValueChange={(v) => v && onChange(v as "S" | "N" | "B")}>
      <SelectTrigger aria-label={label} className="h-8 w-32 rounded-lg border-control">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {TYPES.map((t) => (
          <SelectItem key={t.value} value={t.value}>
            {t.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
