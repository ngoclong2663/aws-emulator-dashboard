"use client";

import { useState } from "react";
import Link from "next/link";

import { ConsoleContainer } from "@/components/console/ConsoleContainer";
import { SimpleTable } from "@/components/console/SimpleTable";
import { TextFilter } from "@/components/console/TextFilter";
import { pluralize } from "@/lib/format";

type TGroup = { name: string; family: string; description: string };
type TParameter = { name: string; value: string | null; source: string; modifiable: boolean; description: string | null };

const isDefault = (g: TGroup) => g.name.startsWith("default.");
const holds = (text: string, filter: string) => text.toLowerCase().includes(filter.trim().toLowerCase());

/** Your own groups first: the default ones are there for every engine. */
export function ParameterGroupsTable({ groups, hrefOf }: { groups: TGroup[]; hrefOf: (name: string) => string }) {
  const [filter, setFilter] = useState("");
  const rows = [...groups].sort((a, b) => Number(isDefault(a)) - Number(isDefault(b))).filter((g) => holds(`${g.name} ${g.family}`, filter));
  return (
    <div className="flex flex-col gap-3">
      <TextFilter value={filter} onChange={setFilter} placeholder="Find parameter groups by name or family" countText={pluralize(rows.length, "match", "matches")} />
      <SimpleTable<TGroup>
        rows={rows}
        keyOf={(g) => g.name}
        empty="No parameter group matches."
        columns={[
          {
            header: "Name",
            cell: (g) => (
              <Link href={hrefOf(g.name)} className="font-bold text-link hover:text-link-hover hover:underline">
                {g.name}
              </Link>
            ),
          },
          { header: "Family", cell: (g) => g.family },
          { header: "Kind", cell: (g) => (isDefault(g) ? "Default" : "Yours") },
          { header: "Description", cell: (g) => g.description || "-" },
        ]}
      />
    </div>
  );
}

/** `isImmediate`: whether a change works without a reboot. */
export function ParametersPanel<TRow extends TParameter>({ parameters, isImmediate }: { parameters: TRow[]; isImmediate: (p: TRow) => boolean }) {
  const [filter, setFilter] = useState("");
  const rows = parameters.filter((p) => holds(`${p.name} ${p.value ?? ""}`, filter));
  return (
    <ConsoleContainer title="Parameters" counter={`(${parameters.length})`} description="The emulator knows fewer parameters than AWS.">
      <div className="flex flex-col gap-3">
        <TextFilter value={filter} onChange={setFilter} placeholder="Find parameters by name or value" countText={pluralize(rows.length, "match", "matches")} />
        <SimpleTable<TRow>
          rows={rows}
          keyOf={(p) => p.name}
          empty="No parameter matches."
          columns={[
            {
              header: "Name",
              cell: (p) => (
                <span className="font-bold" title={p.description ?? undefined}>
                  {p.name}
                </span>
              ),
            },
            { header: "Value", cell: (p) => <span className="font-mono text-[13px] break-all">{p.value ?? "-"}</span> },
            { header: "Source", cell: (p) => (p.source === "user" ? "Set here" : p.source.replaceAll("-", " ")) },
            { header: "Applies", cell: (p) => (isImmediate(p) ? "At once" : "After a reboot") },
            { header: "Can change", cell: (p) => (p.modifiable ? "Yes" : "No") },
          ]}
        />
      </div>
    </ConsoleContainer>
  );
}
