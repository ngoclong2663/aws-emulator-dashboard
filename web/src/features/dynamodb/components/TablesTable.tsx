"use client";

import Link from "next/link";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";

import { KEY_TYPE_LABEL } from "../lib/attribute-values";
import type { TKeyAttribute, TTableSummary } from "../types";
import { TableStatus } from "./TableStatus";

function KeyCell({ attr }: { attr: TKeyAttribute | null }) {
  if (!attr) return <span className="text-counter">-</span>;
  return (
    <span>
      {attr.name} <span className="text-counter">({KEY_TYPE_LABEL[attr.type]})</span>
    </span>
  );
}

type TablesTableProps = {
  tables: TTableSummary[];
  selectedName: string | null;
  onSelect: (name: string) => void;
};

export function TablesTable({ tables, selectedName, onSelect }: TablesTableProps) {
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <span className="sr-only">Select</span>
          </DataHead>
          <DataHead className="w-[26%]">Name</DataHead>
          <DataHead>Status</DataHead>
          <DataHead>Partition key</DataHead>
          <DataHead>Sort key</DataHead>
          <DataHead numeric>Indexes</DataHead>
          <DataHead>Capacity mode</DataHead>
          <DataHead>Created</DataHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tables.map((table) => {
          const selected = table.name === selectedName;
          return (
            <DataRow key={table.name} data-state={selected ? "selected" : undefined} onClick={() => onSelect(table.name)} className="cursor-pointer">
              <TableCell>
                <input
                  type="radio"
                  name="table"
                  checked={selected}
                  onChange={() => onSelect(table.name)}
                  aria-label={`Select ${table.name}`}
                  className="size-4 accent-primary"
                />
              </TableCell>
              <TableCell className="max-w-0">
                <Link
                  href={`/dynamodb/${encodeURIComponent(table.name)}`}
                  onClick={(e) => e.stopPropagation()}
                  className="block truncate font-bold text-link hover:text-link-hover hover:underline"
                >
                  {table.name}
                </Link>
              </TableCell>
              <TableCell>
                <TableStatus status={table.status} />
              </TableCell>
              <TableCell className="text-interactive">
                <KeyCell attr={table.partitionKey} />
              </TableCell>
              <TableCell className="text-interactive">
                <KeyCell attr={table.sortKey} />
              </TableCell>
              <TableCell className="num text-right">{table.indexCount}</TableCell>
              <TableCell className="text-interactive">{table.billingMode === "PAY_PER_REQUEST" ? "On-demand" : "Provisioned"}</TableCell>
              <TableCell className="num text-interactive">{formatDateTime(table.createdAt) ?? "-"}</TableCell>
            </DataRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
