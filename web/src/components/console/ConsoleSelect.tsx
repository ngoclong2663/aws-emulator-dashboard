"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

type ConsoleSelectProps<TValue extends string> = {
  label: string;
  value: TValue;
  options: { value: TValue; label: string }[];
  onChange: (value: TValue) => void;
  className?: string;
};

/** Cloudscape select on top of the shadcn Select. */
export function ConsoleSelect<TValue extends string>({ label, value, options, onChange, className }: ConsoleSelectProps<TValue>) {
  return (
    <Select items={options} value={value} onValueChange={(next) => typeof next === "string" && onChange(next as TValue)}>
      <SelectTrigger aria-label={label} className={cn("h-8 w-full rounded-lg border-control", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
