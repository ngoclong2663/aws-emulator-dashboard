import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { costView, type TCostRow } from "@/features/tags/lib/cost";

import { estimateCost } from "../api/designer-api";
import type { TDesign } from "../model/design";
import { designToEstimate } from "../model/to-cost";
import { designerKeys } from "../query-keys";

/** Waits until the value stops changing for `ms`, so typing in a form asks the API once. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** The design's estimate, asked again when what is priced changes; the last answer stays while the next one comes. */
export function useDesignCost(design: TDesign) {
  const request = useMemo(() => designToEstimate(design), [design]);
  const key = JSON.stringify(request);
  const settledKey = useSettled(key, 400);
  const settled = useMemo(() => JSON.parse(settledKey) as typeof request, [settledKey]);
  const cost = useQuery({
    queryKey: designerKeys.cost(settled),
    queryFn: () => estimateCost(settled),
    enabled: settled.items.length > 0,
    placeholderData: keepPreviousData,
  });
  const rows: TCostRow[] = (cost.data?.items ?? []).map((item) => ({ ...item, key: item.id, href: null }));
  return { cost, rows, view: costView(rows), empty: request.items.length === 0, updating: cost.isFetching || key !== settledKey };
}
