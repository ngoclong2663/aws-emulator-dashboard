"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { DataHead, DataRow } from "@/components/app-shell/data-table";
import { ConfirmDeleteDialog } from "@/components/console/ConfirmDeleteDialog";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { errorMessage } from "@/lib/form-errors";

import { useVpcMutation } from "../hooks/use-vpc";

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

/** A name over its ID, or just the ID. */
export function NameAndId({ name, id }: { name: string | null; id: string }) {
  return (
    <span className="flex flex-col">
      {name ? <span className="font-bold">{name}</span> : null}
      <span className="font-mono text-[13px] text-interactive">{id}</span>
    </span>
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

type TPending = { title: string; what: string; confirm: string; run: () => Promise<unknown> };

/** One confirmation dialog for a tab's deletes. */
export function useConfirmDelete() {
  const [pending, setPending] = useState<TPending | null>(null);
  const mutation = useVpcMutation((run: () => Promise<unknown>) => run());
  const dialog = (
    <ConfirmDeleteDialog
      key={pending?.confirm}
      open={pending !== null}
      title={pending?.title ?? ""}
      description={<>Deletes {pending?.what}. There is no undo.</>}
      confirmText={pending?.confirm ?? ""}
      pending={mutation.isPending}
      onOpenChange={(open) => !open && setPending(null)}
      onConfirm={async () => {
        if (!pending) return;
        try {
          await mutation.mutateAsync(pending.run);
          toast.success(`Deleted ${pending.what}`);
          setPending(null);
        } catch (err) {
          toast.error(errorMessage(err, "It could not be deleted"));
        }
      }}
    />
  );
  return { ask: setPending, dialog };
}
