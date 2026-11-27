"use client";

import type { FormEvent } from "react";

import { ConsoleAlert } from "@/components/console/ConsoleAlert";
import { ConsoleButton } from "@/components/console/ConsoleButton";
import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import type { TItemExplorer } from "../hooks/use-item-explorer";
import { KEY_TYPE_LABEL } from "../lib/attribute-values";
import type { TTableDetails } from "../types";

const OPERATORS = [
  { value: "none", label: "None" },
  { value: "=", label: "Equal to" },
  { value: "<", label: "Less than" },
  { value: "<=", label: "Less than or equal to" },
  { value: ">", label: "Greater than" },
  { value: ">=", label: "Greater than or equal to" },
  { value: "between", label: "Between" },
  { value: "begins_with", label: "Begins with" },
] as const;

type ItemQueryFormProps = { details: TTableDetails; explorer: TItemExplorer };

/** The AWS console's "Scan or query items" panel. */
export function ItemQueryForm({ details, explorer }: ItemQueryFormProps) {
  const { form, update, partitionKey, sortKey } = explorer;
  const sources = [
    { value: "", label: `Table - ${details.name}` },
    ...details.indexes.map((i) => ({ value: i.name, label: `${i.kind === "GSI" ? "Global" : "Local"} index - ${i.name}` })),
  ];

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    explorer.run();
  };

  return (
    <ConsoleContainer title="Scan or query items">
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Operation" className="flex gap-6">
          {(["scan", "query"] as const).map((mode) => (
            <label key={mode} className="flex cursor-pointer items-center gap-2 font-bold">
              <input type="radio" name="mode" value={mode} checked={form.mode === mode} onChange={() => update({ mode })} className="size-4 accent-primary" />
              {mode === "scan" ? "Scan" : "Query"}
            </label>
          ))}
        </div>

        <Field className="max-w-md">
          <FieldLabel>Select a table or index</FieldLabel>
          <Select items={sources} value={form.indexName} onValueChange={(v) => update({ indexName: (v as string) ?? "" })}>
            <SelectTrigger aria-label="Table or index" className="h-8 w-full rounded-lg border-control">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sources.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        {form.mode === "query" && partitionKey ? (
          <div className="flex flex-col gap-4">
            <Field className="max-w-md">
              <FieldLabel htmlFor="pk-value">
                {partitionKey.name} <span className="font-normal text-counter">(Partition key, {KEY_TYPE_LABEL[partitionKey.type]})</span>
              </FieldLabel>
              <Input id="pk-value" value={form.partitionValue} onChange={(e) => update({ partitionValue: e.target.value })} placeholder="Enter partition key value" className="h-8 rounded-lg border-control" />
            </Field>
            {sortKey ? (
              <Field>
                <FieldLabel>
                  {sortKey.name} <span className="font-normal text-counter">(Sort key, {KEY_TYPE_LABEL[sortKey.type]}) - optional</span>
                </FieldLabel>
                <div className="flex flex-wrap gap-2">
                  <Select items={OPERATORS} value={form.sortOperator} onValueChange={(v) => update({ sortOperator: (v ?? "none") as typeof form.sortOperator })}>
                    <SelectTrigger aria-label="Sort key condition" className="h-8 w-56 rounded-lg border-control">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {OPERATORS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {form.sortOperator !== "none" ? (
                    <Input aria-label="Sort key value" value={form.sortValue} onChange={(e) => update({ sortValue: e.target.value })} placeholder="Enter sort key value" className="h-8 w-56 rounded-lg border-control" />
                  ) : null}
                  {form.sortOperator === "between" ? (
                    <>
                      <span className="self-center text-counter">and</span>
                      <Input aria-label="Second sort key value" value={form.sortValue2} onChange={(e) => update({ sortValue2: e.target.value })} placeholder="Enter sort key value" className="h-8 w-56 rounded-lg border-control" />
                    </>
                  ) : null}
                </div>
              </Field>
            ) : null}
            <label className="flex w-fit items-center gap-2">
              <input type="checkbox" checked={form.descending} onChange={(e) => update({ descending: e.target.checked })} className="size-4 accent-primary" />
              Sort descending
            </label>
          </div>
        ) : null}

        {explorer.formError ? <ConsoleAlert type="error">{explorer.formError}</ConsoleAlert> : null}

        <div className="flex gap-2">
          <ConsoleButton type="submit" variant="primary">
            Run
          </ConsoleButton>
          <ConsoleButton type="button" onClick={explorer.reset}>
            Reset
          </ConsoleButton>
        </div>
      </form>
    </ConsoleContainer>
  );
}
