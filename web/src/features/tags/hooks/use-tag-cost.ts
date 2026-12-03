import { typeLabel } from "../lib/labels";
import type { TCostItem, TCostLine, TCostRate } from "../types";
import { useTagCost } from "./use-tags";

export type TCostLineRow = { key: string; item: TCostItem; line: TCostLine; first: boolean };
export type TCostRateRow = { key: string; item: TCostItem; rate: TCostRate };

/** The estimate as the page shows it: monthly lines, per-use prices, what is free and what isn't priced. */
export function useTagCostView(tagKey: string, tagValue: string | null) {
  const cost = useTagCost(tagKey, tagValue, true);
  const items = cost.data?.items ?? [];
  const lines: TCostLineRow[] = items.flatMap((item) => item.lines.map((line, i) => ({ key: `${item.arn}#${i}`, item, line, first: i === 0 })));
  const rates: TCostRateRow[] = items.flatMap((item) => item.perUse.map((rate, i) => ({ key: `${item.arn}#${i}`, item, rate })));
  const counts = new Map<string, number>();
  for (const item of items.filter((i) => i.charge === "free")) counts.set(typeLabel(item.type), (counts.get(typeLabel(item.type)) ?? 0) + 1);
  const free = [...counts.entries()].map(([label, n]) => (n > 1 ? `${label} (${n})` : label));
  const unpriced = items.filter((i) => i.charge === "unpriced");
  return { cost, lines, rates, free, unpriced };
}
