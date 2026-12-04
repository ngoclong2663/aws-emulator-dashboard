"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { CostReport } from "@/features/tags/components/CostReport";

import { useDesignCost } from "../hooks/use-design-cost";
import type { TDesign } from "../model/design";

/** What the design would cost a month on AWS, before anything exists: prices from AWS's Price List API or the saved public prices. */
export function DesignCostPanel({ design }: { design: TDesign }) {
  const { cost, rows, empty, updating } = useDesignCost(design);
  if (empty) return <p className="py-6 text-center text-muted-foreground">Add a component on the Design tab to see what it would cost.</p>;
  if (cost.isError && !cost.data) return <p className="py-6 text-center text-muted-foreground">Couldn&apos;t estimate the cost: {cost.error?.message}</p>;
  if (!cost.data) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="flex flex-col gap-2" aria-busy={updating}>
      <p className="h-5 text-sm text-muted-foreground" aria-live="polite">
        {updating ? "Updating the estimate…" : ""}
      </p>
      <CostReport
        cost={cost.data}
        rows={rows}
        disclaimer={
          <p>
            An estimate of the design on AWS. Buckets and tables are counted empty; functions, queues, events and load balancer capacity are paid per use. Free tier, savings plans, reserved
            instances, data transfer and taxes aren&apos;t counted. Prices come from AWS, with your credentials, and are kept for a day.
          </p>
        }
      />
    </div>
  );
}
