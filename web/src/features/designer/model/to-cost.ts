import type { TEstimateRequest, TEstimateRequestItem } from "@/features/tags/types";

import type { TDesign } from "./design";
import { designResources } from "./to-diagram";

/** The API takes at most this many resources: past it, only the paid ones are sent. */
const MAX_ITEMS = 100;

/** What the design would make, as the cost estimate takes it: paid resources with their facts, free ones (VPC, subnets, roles…) without. */
export function designToEstimate(design: TDesign): TEstimateRequest {
  const { nodes, facts } = designResources(design);
  const all: TEstimateRequestItem[] = nodes.map((n, i) => ({ id: `r${i + 1}`, name: n.name, service: n.service, type: n.type, fact: facts.get(n.arn) ?? null }));
  return { region: design.region, items: all.length > MAX_ITEMS ? all.filter((i) => i.fact !== null).slice(0, MAX_ITEMS) : all };
}
