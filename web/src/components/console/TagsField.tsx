"use client";

import { Input } from "@/components/ui/input";

import { ConsoleButton } from "./ConsoleButton";

type TRow = { key: string; value: string };
type TagsFieldProps = { tags: TRow[]; onChange: (tags: TRow[]) => void; noun?: string; addLabel?: string };

/** Editable key/value rows: tags, or a secret's key/value pairs. */
export function TagsField({ tags, onChange, noun = "tag", addLabel = "Add tag" }: TagsFieldProps) {
  const set = (index: number, patch: Partial<TRow>) => onChange(tags.map((t, i) => (i === index ? { ...t, ...patch } : t)));
  return (
    <div className="flex flex-col items-start gap-2">
      {tags.map((tag, i) => (
        <div key={i} className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
          <Input aria-label={`Key of ${noun} ${i + 1}`} placeholder="Key" autoComplete="off" value={tag.key} onChange={(e) => set(i, { key: e.target.value })} />
          <Input aria-label={`Value of ${noun} ${i + 1}`} placeholder="Value" autoComplete="off" value={tag.value} onChange={(e) => set(i, { value: e.target.value })} />
          <ConsoleButton type="button" aria-label={`Remove ${noun} ${i + 1}`} onClick={() => onChange(tags.filter((_, at) => at !== i))}>
            Remove
          </ConsoleButton>
        </div>
      ))}
      <ConsoleButton type="button" onClick={() => onChange([...tags, { key: "", value: "" }])}>
        {addLabel}
      </ConsoleButton>
    </div>
  );
}
