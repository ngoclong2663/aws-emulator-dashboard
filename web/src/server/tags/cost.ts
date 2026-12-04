import "server-only";

import type { TCostProblem, TTagCost } from "@/features/tags/types";
import { getEmulatorConfig } from "@/server/emulator/config";

import { costFacts } from "./cost-facts";
import { estimate, keysOf, planOf, type TPrice, type TPriceKey, type TPriceOrigin } from "./cost-rules";
import { credentialsProblem, PriceListError, PROBLEMS, pricesOf } from "./price-list";
import { listTaggedResources } from "./resources";
import { savedPricesOf } from "./saved-prices";

type TPricesFor = { prices: Map<string, TPrice | null> | null; problem: TCostProblem | null; origin: TPriceOrigin };

/**
 * The prices of these keys, or why there are none. With AWS credentials: AWS's Price List API.
 * Without, or when AWS refuses or can't be reached: the saved public prices (`make prices`); a
 * refusal is still reported. Nothing is asked when no key is needed.
 */
export async function pricesFor(keys: TPriceKey[]): Promise<TPricesFor> {
  const live: TPriceOrigin = { source: "aws", savedOn: null };
  if (keys.length === 0) return { prices: new Map(), problem: null, origin: live };
  let problem = await credentialsProblem();
  if (!problem) {
    try {
      return { prices: await pricesOf(keys), problem: null, origin: live };
    } catch (error) {
      if (!(error instanceof PriceListError)) throw error;
      problem = error.problem;
    }
  }
  const saved = await savedPricesOf(keys);
  if (saved) return { prices: saved.prices, problem: problem.code === "NO_CREDENTIALS" ? null : problem, origin: { source: "saved", savedOn: saved.savedOn } };
  return { prices: null, problem: problem.code === "NO_CREDENTIALS" ? PROBLEMS.NO_PRICES : problem, origin: live };
}

/** What the tagged resources would cost a month on AWS: what they are from the emulator, prices from AWS's Price List API. */
export async function tagCost(key: string, value: string | undefined): Promise<TTagCost> {
  const resources = await listTaggedResources(key, value);
  const { region } = getEmulatorConfig();
  const facts = resources.length ? await costFacts(resources) : new Map();
  const plans = resources.map((r) => planOf(r, facts.get(r.arn), region));
  const { prices, problem, origin } = await pricesFor(keysOf(plans));
  return estimate(
    resources.map(({ arn, service, type, id, name, vpcId }) => ({ arn, service, type, id, name, vpcId })),
    plans,
    prices,
    region,
    problem,
    origin,
  );
}
