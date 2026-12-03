import { costView, type TCostRow } from "../lib/cost";
import { hrefOf } from "../lib/labels";
import { useTagCost } from "./use-tags";

/** The tag's estimate, as rows of the cost report (each links to its resource's page). */
export function useTagCostView(tagKey: string, tagValue: string | null) {
  const cost = useTagCost(tagKey, tagValue, true);
  const rows: TCostRow[] = (cost.data?.items ?? []).map((item) => ({ ...item, key: item.arn, href: hrefOf(item) }));
  return { cost, rows, view: costView(rows) };
}
