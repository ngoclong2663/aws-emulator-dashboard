import type { ReactNode } from "react";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";

type TColumn<TRow> = { header: string; numeric?: boolean; cell: (row: TRow) => ReactNode };

/** A read-only Cloudscape table. */
export function SimpleTable<TRow>({ rows, keyOf, columns, empty }: { rows: TRow[]; keyOf: (row: TRow) => string; columns: TColumn<TRow>[]; empty: string }) {
  if (rows.length === 0) return <p className="py-6 text-center text-muted-foreground">{empty}</p>;
  return (
    <Table>
      <TableHeader className="[&_tr]:border-border">
        <TableRow className="hover:bg-transparent">
          {columns.map((c) => (
            <DataHead key={c.header} numeric={c.numeric}>
              {c.header === "Actions" ? <span className="sr-only">Actions</span> : c.header}
            </DataHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <DataRow key={keyOf(row)}>
            {columns.map((c) => (
              <TableCell key={c.header} className={c.numeric ? "num text-right" : undefined}>
                {c.cell(row)}
              </TableCell>
            ))}
          </DataRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function RowAction({ label, children, disabled, onClick }: { label: string; children: ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="font-bold text-link hover:text-link-hover hover:underline disabled:text-muted-foreground disabled:no-underline"
    >
      {children}
    </button>
  );
}
