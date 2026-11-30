"use client";

import { ConsoleButton } from "@/components/console/ConsoleButton";
import { RadioRow } from "@/components/console/RadioRow";
import { TagsField } from "@/components/console/TagsField";
import { FieldError } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

import type { TValueEditor } from "../hooks/use-value-editor";

export function ValueEditor({ editor }: { editor: TValueEditor }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <RadioRow
        label="Value format"
        value={editor.mode}
        onChange={editor.switchMode}
        options={[
          { value: "pairs", label: "Key/value pairs", hint: "Stored as JSON" },
          { value: "text", label: "Plain text", hint: "Stored exactly as typed" },
        ]}
      />
      {editor.mode === "pairs" ? (
        <TagsField tags={editor.pairs} onChange={editor.setPairs} noun="pair" addLabel="Add row" />
      ) : (
        <Textarea
          aria-label="Secret value"
          rows={5}
          spellCheck={false}
          autoComplete="off"
          value={editor.text}
          onChange={(e) => editor.setText(e.target.value)}
          className="max-h-72 border-control font-mono text-[13px]"
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <ConsoleButton type="button" disabled={editor.generating} onClick={editor.generate}>
          {editor.generating ? "Generating…" : "Generate password"}
        </ConsoleButton>
        <span className="text-xs text-counter">{editor.mode === "pairs" ? "Fills the value of the last row." : "Replaces the text."} 32 letters and digits.</span>
      </div>
      {editor.error ? <FieldError>{editor.error}</FieldError> : null}
    </div>
  );
}
