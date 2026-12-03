import "server-only";

import type { TCostProblem, TTagCost } from "@/features/tags/types";
import { getEmulatorConfig } from "@/server/emulator/config";

import { costFacts } from "./cost-facts";
import { estimate, keysOf, planOf, type TPrice, type TPriceKey } from "./cost-rules";
import { credentialsProblem, PriceListError, pricesOf } from "./price-list";
import { listTaggedResources } from "./resources";

/** The prices of these keys from AWS's Price List API, or why there are none. Nothing is asked when no key is needed. */
export async function pricesFor(keys: TPriceKey[]): Promise<{ prices: Map<string, TPrice | null> | null; problem: TCostProblem | null }> {
  if (keys.length === 0) return { prices: new Map(), problem: null };
  const problem = await credentialsProblem();
  if (problem) return { prices: null, problem };
  try {
    return { prices: await pricesOf(keys), problem: null };
  } catch (error) {
    if (!(error instanceof PriceListError)) throw error;
    return { prices: null, problem: error.problem };
  }
}

/** What the tagged resources would cost a month on AWS: what they are from the emulator, prices from AWS's Price List API. */
export async function tagCost(key: string, value: string | undefined): Promise<TTagCost> {
  const resources = await listTaggedResources(key, value);
  const { region } = getEmulatorConfig();
  const facts = resources.length ? await costFacts(resources) : new Map();
  const plans = resources.map((r) => planOf(r, facts.get(r.arn), region));
  const { prices, problem } = await pricesFor(keysOf(plans));
  return estimate(
    resources.map(({ arn, service, type, id, name, vpcId }) => ({ arn, service, type, id, name, vpcId })),
    plans,
    prices,
    region,
    problem,
  );
}
