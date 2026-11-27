"use client";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type { TItemExplorer } from "../hooks/use-item-explorer";
import { formatCell } from "../lib/attribute-values";
import type { TItem } from "../types";

type ItemsTableProps = { explorer: TItemExplorer; onOpen: (item: TItem) => void };

/** Items with key attributes first; the partition key value opens the item editor. */
export function ItemsTable({ explorer, onOpen }: ItemsTableProps) {
  const { items, columns, tableKeys } = explorer;
  const keyNames = tableKeys.filter(Boolean).map((k) => k!.name);

  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          <DataHead className="w-10">
            <Checkbox checked={explorer.allSelected} indeterminate={explorer.someSelected} onCheckedChange={explorer.toggleAll} aria-label="Select all items" />
          </DataHead>
          {columns.map((column) => (
            <DataHead key={column}>
              {column}
              {keyNames.includes(column) ? <span className="ml-1 font-normal text-counter">{column === keyNames[0] ? "(PK)" : "(SK)"}</span> : null}
            </DataHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((item) => {
          const id = explorer.idOf(item);
          return (
            <DataRow key={id} data-state={explorer.selected[id] ? "selected" : undefined}>
              <TableCell>
                <Checkbox checked={Boolean(explorer.selected[id])} onCheckedChange={() => explorer.toggle(item)} aria-label="Select item" />
              </TableCell>
              {columns.map((column, i) => {
                const text = formatCell(item[column]);
                return (
                  <TableCell key={column} className={cn("max-w-64 truncate", !item[column] && "text-counter")} title={text}>
                    {i === 0 ? (
                      <button type="button" onClick={() => onOpen(item)} className="max-w-full truncate font-bold text-link hover:text-link-hover hover:underline">
                        {text}
                      </button>
                    ) : item[column] ? (
                      <span className={cn("N" in item[column] && "num")}>{text}</span>
                    ) : (
                      "-"
                    )}
                  </TableCell>
                );
              })}
            </DataRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
