import "server-only";

import type { TCostEstimate, TEstimateRequest } from "@/features/tags/types";

import { pricesFor } from "./cost";
import { keysOf, planOf, priced } from "./cost-rules";

/** What resources that don't exist yet would cost a month on AWS: the caller says what they are, AWS's prices what they cost. */
export async function estimateCost({ region, items }: TEstimateRequest): Promise<TCostEstimate> {
  const plans = items.map((i) => planOf(i, i.fact ?? undefined, region));
  const { prices, problem, origin } = await pricesFor(keysOf(plans));
  return priced(
    items.map(({ id, name, service, type }) => ({ id, name, service, type })),
    plans,
    prices,
    region,
    problem,
    origin,
  );
}
