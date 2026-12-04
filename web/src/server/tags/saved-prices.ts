import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { priceKeyId, savedPrice, type TPrice, type TPriceKey, type TSavedPrices } from "./cost-rules";

/**
 * AWS's public prices saved by `make prices` (scripts/prices.py) in prices/<region>.json at the
 * repository's root: they need no AWS credentials. PRICES_DIR points elsewhere (the containers
 * mount the folder at /prices).
 */
function folders(): string[] {
  if (process.env.PRICES_DIR) return [process.env.PRICES_DIR];
  // `next dev` and `next start` run in web/; a build copied elsewhere may run beside prices/.
  return [path.join(process.cwd(), "..", "prices"), path.join(process.cwd(), "prices")];
}

const REGION = /^[a-z]{2}(?:-[a-z]+)+-\d$/u;

type TStore = { files: Map<string, Promise<TSavedPrices | null>> };
const store = globalThis as typeof globalThis & { __savedPrices?: TStore };
store.__savedPrices ??= { files: new Map() };
const state: TStore = store.__savedPrices;

async function load(region: string): Promise<TSavedPrices | null> {
  if (!REGION.test(region)) return null;
  for (const folder of folders()) {
    try {
      const saved = JSON.parse(await readFile(path.join(folder, `${region}.json`), "utf8")) as TSavedPrices;
      if (saved.version === 1 && saved.region === region) return saved;
    } catch {
      // Not in this folder: try the next.
    }
  }
  return null;
}

/** The saved file of a region, read once (null: there is none). */
function savedFile(region: string): Promise<TSavedPrices | null> {
  let file = state.files.get(region);
  if (!file) {
    file = load(region);
    state.files.set(region, file);
    // Don't remember a missing file: `make prices` may write it while the console runs.
    void file.then((f) => {
      if (!f) state.files.delete(region);
    });
  }
  return file;
}

const regionOf = (key: TPriceKey) => key.filters.find(([field]) => field === "regionCode")?.[1] ?? "";

/** The saved price of each key, by its ID, and the files' day; null when a key's region has no saved file. */
export async function savedPricesOf(keys: TPriceKey[]): Promise<{ prices: Map<string, TPrice | null>; savedOn: string } | null> {
  const prices = new Map<string, TPrice | null>();
  let savedOn = "";
  for (const key of keys) {
    const saved = await savedFile(regionOf(key));
    if (!saved) return null;
    if (!savedOn || saved.savedOn < savedOn) savedOn = saved.savedOn;
    prices.set(priceKeyId(key), savedPrice(saved, key));
  }
  return { prices, savedOn };
}
