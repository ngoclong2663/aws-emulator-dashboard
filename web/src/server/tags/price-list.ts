import "server-only";

import { GetProductsCommand, PricingClient } from "@aws-sdk/client-pricing";

import type { TCostProblem, TCostProblemCode } from "@/features/tags/types";

import { choosePrice, priceKeyId, type TPrice, type TPriceKey } from "./cost-rules";

/**
 * AWS's real Price List API, signed with your own AWS credentials (the default chain: AWS_PROFILE,
 * the AWS_* variables, SSO), never the emulator's. It answers in us-east-1 for every region.
 * PRICE_LIST_ENDPOINT points it elsewhere: only for tests, at a stand-in serving AWS's price files.
 */
const ENDPOINT = "https://api.pricing.us-east-1.amazonaws.com";
const DAY_MS = 24 * 60 * 60 * 1000;
/** GetProducts calls at a time. */
const AT_ONCE = 4;

export const PROBLEMS: Record<TCostProblemCode, TCostProblem> = {
  NO_CREDENTIALS: {
    code: "NO_CREDENTIALS",
    message:
      "No AWS credentials were found. Prices come from AWS's Price List API with your own credentials: set AWS_PROFILE (or run aws sso login), then restart the console's API.",
  },
  NO_PRICES: {
    code: "NO_PRICES",
    message:
      "No AWS credentials were found, and there are no saved prices for this region. Run make prices to save AWS's public prices (no credentials needed), or set AWS_PROFILE (or run aws sso login), then restart the console's API.",
  },
  ACCESS_DENIED: { code: "ACCESS_DENIED", message: "AWS refused your credentials for the Price List API. They need pricing:GetProducts." },
  PRICE_LIST_FAILED: { code: "PRICE_LIST_FAILED", message: "AWS's Price List API couldn't be reached." },
};

const REFUSED = new Set([
  "AccessDeniedException",
  "UnrecognizedClientException",
  "InvalidSignatureException",
  "ExpiredTokenException",
  "InvalidClientTokenId",
  "SignatureDoesNotMatch",
]);

export class PriceListError extends Error {
  constructor(readonly problem: TCostProblem) {
    super(problem.message);
  }
}

type TStore = { version: number; client?: PricingClient; endpoint?: string; prices: Map<string, { at: number; price: TPrice | null }> };
/** Bump when the price keys or their reading change, so a hot-reloaded dev server forgets old prices. */
const PRICES_VERSION = 1;
// Survives hot reloads in `next dev`: prices are kept for a day.
const store = globalThis as typeof globalThis & { __priceList?: TStore };
if (store.__priceList?.version !== PRICES_VERSION) store.__priceList = { version: PRICES_VERSION, prices: new Map() };
const state: TStore = store.__priceList;

function client(): PricingClient {
  const endpoint = process.env.PRICE_LIST_ENDPOINT || ENDPOINT;
  if (!state.client || state.endpoint !== endpoint) {
    state.client?.destroy();
    state.client = new PricingClient({ region: "us-east-1", endpoint, maxAttempts: 3 });
    state.endpoint = endpoint;
  }
  return state.client;
}

/** Null when the default chain finds credentials. Nothing is sent to AWS. */
export async function credentialsProblem(): Promise<TCostProblem | null> {
  try {
    await client().config.credentials();
    return null;
  } catch {
    return PROBLEMS.NO_CREDENTIALS;
  }
}

async function fetchPrice(key: TPriceKey): Promise<TPrice | null> {
  const list: string[] = [];
  let NextToken: string | undefined;
  do {
    const page = await client().send(
      new GetProductsCommand({
        ServiceCode: key.service,
        Filters: key.filters.map(([Field, Value]) => ({ Type: "TERM_MATCH", Field, Value })),
        FormatVersion: "aws_v1",
        MaxResults: 100,
        NextToken,
      }),
    );
    // Each product is JSON text (a String object in the SDK).
    list.push(...(page.PriceList ?? []).map((p: unknown) => String(p)));
    NextToken = page.NextToken;
  } while (NextToken);
  return choosePrice(list, key.usage);
}

function problemOf(error: unknown): TCostProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "CredentialsProviderError") return PROBLEMS.NO_CREDENTIALS;
  return REFUSED.has(name) ? PROBLEMS.ACCESS_DENIED : PROBLEMS.PRICE_LIST_FAILED;
}

/** AWS's price for each key, by its ID (null: AWS has no such product). Throws a PriceListError. */
export async function pricesOf(keys: TPriceKey[]): Promise<Map<string, TPrice | null>> {
  const now = Date.now();
  const prices = new Map<string, TPrice | null>();
  const missing: TPriceKey[] = [];
  for (const key of keys) {
    const kept = state.prices.get(priceKeyId(key));
    if (kept && now - kept.at < DAY_MS) prices.set(priceKeyId(key), kept.price);
    else missing.push(key);
  }
  try {
    for (let i = 0; i < missing.length; i += AT_ONCE) {
      const batch = missing.slice(i, i + AT_ONCE);
      const found = await Promise.all(batch.map(fetchPrice));
      batch.forEach((key, j) => {
        prices.set(priceKeyId(key), found[j]);
        state.prices.set(priceKeyId(key), { at: now, price: found[j] });
      });
    }
  } catch (error) {
    throw new PriceListError(problemOf(error));
  }
  return prices;
}
