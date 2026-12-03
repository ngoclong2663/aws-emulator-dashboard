import "server-only";

import type { TCostProblem, TTagCost } from "@/features/tags/types";
import { getEmulatorConfig } from "@/server/emulator/config";

import { costFacts } from "./cost-facts";
import { estimate, keysOf, planOf, type TPrice } from "./cost-rules";
import { credentialsProblem, PriceListError, pricesOf } from "./price-list";
import { listTaggedResources } from "./resources";

/** What the tagged resources would cost a month on AWS: what they are from the emulator, prices from AWS's Price List API. */
export async function tagCost(key: string, value: string | undefined): Promise<TTagCost> {
  const resources = await listTaggedResources(key, value);
  const { region } = getEmulatorConfig();
  const facts = resources.length ? await costFacts(resources) : new Map();
  const plans = resources.map((r) => planOf(r, facts.get(r.arn), region));
  const keys = keysOf(plans);

  let prices: Map<string, TPrice | null> | null = new Map();
  let problem: TCostProblem | null = null;
  if (keys.length) {
    problem = await credentialsProblem();
    if (problem) prices = null;
    else
      try {
        prices = await pricesOf(keys);
      } catch (error) {
        if (!(error instanceof PriceListError)) throw error;
        problem = error.problem;
        prices = null;
      }
  }
  return estimate(
    resources.map(({ arn, service, type, id, name, vpcId }) => ({ arn, service, type, id, name, vpcId })),
    plans,
    prices,
    region,
    problem,
  );
}
