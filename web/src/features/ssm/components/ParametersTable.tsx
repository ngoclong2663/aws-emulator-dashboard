"use client";

import Link from "next/link";
import { ChevronDownIcon, ChevronRightIcon, FolderIcon } from "lucide-react";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, pluralize } from "@/lib/format";

import type { TTreeRow } from "../tree";
import { parameterHref } from "./CreateParameterDialog";

type ParametersTableProps = {
  rows: TTreeRow[];
  allNames: string[];
  selected: string[];
  onPick: (names: string[], on: boolean) => void;
  onToggleFolder: (path: string) => void;
};

const INDENT = 24;

export function ParametersTable({ rows, allNames, selected, onPick, onToggleFolder }: ParametersTableProps) {
  const picked = new Set(selected);
  const box = (names: string[], label: string) => {
    const count = names.filter((n) => picked.has(n)).length;
    const all = names.length > 0 && count === names.length;
    return <Checkbox aria-label={label} checked={all} indeterminate={count > 0 && !all} onCheckedChange={() => onPick(names, !all)} />;
  };
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">{box(allNames, "Select all parameters")}</DataHead>
          <DataHead className="w-[46%]">Name</DataHead>
          <DataHead>Type</DataHead>
          <DataHead>Tier</DataHead>
          <DataHead numeric>Version</DataHead>
          <DataHead>Last modified</DataHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) =>
          row.kind === "folder" ? (
            <DataRow key={`folder:${row.path}`}>
              <TableCell>{box(row.names, `Select everything in ${row.path}`)}</TableCell>
              <TableCell colSpan={5}>
                <button
                  type="button"
                  aria-expanded={row.open}
                  onClick={() => onToggleFolder(row.path)}
                  style={{ paddingLeft: row.depth * INDENT }}
                  className="flex items-center gap-1.5 text-interactive hover:text-link"
                >
                  {row.open ? <ChevronDownIcon className="size-4" aria-hidden="true" /> : <ChevronRightIcon className="size-4" aria-hidden="true" />}
                  <FolderIcon className="size-4" aria-hidden="true" />
                  <span className="font-bold">{row.label}/</span>
                  <span className="num text-counter">{pluralize(row.count, "parameter")}</span>
                </button>
              </TableCell>
            </DataRow>
          ) : (
            <DataRow key={row.parameter.name} data-state={picked.has(row.parameter.name) ? "selected" : undefined}>
              <TableCell>{box([row.parameter.name], `Select ${row.parameter.name}`)}</TableCell>
              <TableCell className="max-w-0">
                <Link
                  href={parameterHref(row.parameter.name)}
                  title={row.parameter.name}
                  style={{ paddingLeft: row.depth * INDENT }}
                  className="block truncate font-bold text-link hover:text-link-hover hover:underline"
                >
                  {row.label}
                </Link>
              </TableCell>
              <TableCell className="text-interactive">{row.parameter.type}</TableCell>
              <TableCell className="text-interactive">{row.parameter.tier}</TableCell>
              <TableCell className="num text-right">{row.parameter.version}</TableCell>
              <TableCell className="num text-interactive">{formatDateTime(row.parameter.lastModifiedAt) ?? "-"}</TableCell>
            </DataRow>
          ),
        )}
      </TableBody>
    </Table>
  );
}
