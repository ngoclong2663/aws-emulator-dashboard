import type { ComponentProps } from "react";

import { TableHead, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/** Cloudscape table header cell: bold, interactive grey, thin dividers between columns. */
export function DataHead({ className, numeric, ...props }: ComponentProps<typeof TableHead> & { numeric?: boolean }) {
  return (
    <TableHead
      className={cn(
        "relative h-10 px-3 font-bold text-interactive",
        "after:absolute after:top-1/2 after:right-0 after:h-4 after:w-px after:-translate-y-1/2 after:bg-border last:after:hidden",
        numeric && "text-right",
        className,
      )}
      {...props}
    />
  );
}

/** A data row: divider rule, light hover; selected rows take the Cloudscape selected fill and edge. */
export function DataRow({ className, ...props }: ComponentProps<typeof TableRow>) {
  return (
    <TableRow
      className={cn(
        "h-10 border-rule hover:bg-raised data-[state=selected]:bg-active data-[state=selected]:shadow-[inset_0_0_0_1px_var(--link)] [&>td]:px-3",
        className,
      )}
      {...props}
    />
  );
}
