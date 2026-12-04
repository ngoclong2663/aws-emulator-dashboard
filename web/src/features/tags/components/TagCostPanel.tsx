"use client";

import { Skeleton } from "@/components/ui/skeleton";

import { useTagCostView } from "../hooks/use-tag-cost";
import { CostReport } from "./CostReport";

type TagCostPanelProps = { tagKey: string; tagValue: string | null };

/** What the tag's resources would cost a month on AWS: what they are from the emulator, prices from AWS's Price List API or the saved public prices. */
export function TagCostPanel({ tagKey, tagValue }: TagCostPanelProps) {
  const { cost, rows } = useTagCostView(tagKey, tagValue);
  if (cost.isError) return <p className="py-6 text-center text-muted-foreground">Couldn&apos;t load the cost: {cost.error?.message}</p>;
  if (!cost.data) return <Skeleton className="h-96 w-full" />;
  if (rows.length === 0) return <p className="py-6 text-center text-muted-foreground">No resource has this tag.</p>;
  return (
    <CostReport
      cost={cost.data}
      rows={rows}
      disclaimer={
        <p>
          An estimate. Free tier, savings plans, reserved instances, data transfer and taxes aren&apos;t counted. What each resource is comes from the emulator; prices come from AWS, with your
          credentials, and are kept for a day.
        </p>
      }
    />
  );
}
