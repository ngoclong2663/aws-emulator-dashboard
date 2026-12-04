/**
 * The body of POST /cost/estimate, checked by hand so both APIs refuse the same bodies with the
 * same messages: `{ region, items: [{ id, name, service, type, fact }] }`. Only the fields a
 * fact's kind has are kept. Pure: no AWS call.
 */
import { ApiError } from "@/server/http/api-error";

import type { TCostFact, TEstimateRequest, TEstimateRequestItem } from "@/features/tags/types";

export const MAX_ESTIMATE_ITEMS = 100;

type TField = [name: string, type: "text" | "bool" | "int", max?: number];

/** Each fact kind's fields, as epic 16 reads them from the emulator. */
export const FACT_FIELDS: Record<TCostFact["kind"], TField[]> = {
  instance: [["instanceType", "text"], ["platform", "text"], ["tenancy", "text"], ["running", "bool"], ["publicIp", "bool"]],
  volume: [["sizeGb", "int", 1_000_000], ["volumeType", "text"]],
  balancer: [["balancerType", "text"], ["publicZones", "int", 64]],
  nat: [],
  address: [],
  database: [["instanceClass", "text"], ["engine", "text"], ["multiAz", "bool"], ["storageGb", "int", 1_000_000], ["storageType", "text"]],
  cache: [["nodeType", "text"], ["engine", "text"], ["nodes", "int", 1000]],
  "serverless-cache": [],
  bucket: [["bytes", "int", 1e15]],
  table: [["bytes", "int", 1e15], ["onDemand", "bool"], ["read", "int", 1_000_000], ["write", "int", 1_000_000]],
  function: [["arm", "bool"], ["memoryMb", "int", 10240]],
  queue: [["fifo", "bool"]],
  bus: [],
  secret: [],
  parameter: [["advanced", "bool"]],
  topic: [["fifo", "bool"]],
  cdn: [["priceClass", "text"]],
  dns: [],
  api: [],
  efs: [["throughput", "text"], ["infrequentAccess", "bool"]],
  stream: [["mode", "text"], ["shards", "int", 100_000], ["retentionHours", "int", 8760]],
  key: [["rotation", "bool"]],
};

const REGION = /^[a-z]{2}(-[a-z]+)+-[0-9]{1,2}$/u;
const NAME_PART = /^[a-z0-9-]{1,64}$/u;
const TEXT = /^[A-Za-z0-9 ._-]{1,64}$/u;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** Characters, as Rust counts them (not UTF-16 units). */
const length = (s: string) => [...s].length;

function factOf(raw: unknown, n: number): TCostFact | null | string {
  if (raw === undefined || raw === null) return null;
  if (!isObject(raw)) return `Resource ${n}: fact must be an object or null`;
  const kind = raw.kind;
  if (typeof kind !== "string" || !Object.hasOwn(FACT_FIELDS, kind)) return `Resource ${n}: fact.kind isn't a kind the console prices`;
  const fact: Record<string, unknown> = { kind };
  for (const [name, type, max = 0] of FACT_FIELDS[kind as TCostFact["kind"]]) {
    const v = raw[name];
    if (type === "text" && !(typeof v === "string" && TEXT.test(v))) return `Resource ${n}: fact.${name} must be 1 to 64 letters, digits, spaces or . _ -`;
    if (type === "bool" && typeof v !== "boolean") return `Resource ${n}: fact.${name} must be true or false`;
    if (type === "int" && !(typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max)) return `Resource ${n}: fact.${name} must be a whole number from 0 to ${max}`;
    fact[name] = v;
  }
  return fact as TCostFact;
}

/** The first thing wrong with the items, or the items. */
function itemsOf(raw: unknown): TEstimateRequestItem[] | string {
  if (!Array.isArray(raw)) return "Send the resources as a list";
  if (raw.length === 0) return "Send at least one resource";
  if (raw.length > MAX_ESTIMATE_ITEMS) return `At most ${MAX_ESTIMATE_ITEMS} resources`;
  const items: TEstimateRequestItem[] = [];
  const ids = new Set<string>();
  for (const [i, item] of raw.entries()) {
    const n = i + 1;
    if (!isObject(item)) return `Resource ${n} must be an object`;
    const { id, name, service, type } = item;
    if (typeof id !== "string" || length(id) < 1 || length(id) > 128) return `Resource ${n}: id must be 1 to 128 characters`;
    if (ids.has(id)) return `Resource ${n}: id ${id} is used twice`;
    ids.add(id);
    if (typeof name !== "string" || length(name) < 1 || length(name) > 256) return `Resource ${n}: name must be 1 to 256 characters`;
    if (typeof service !== "string" || !NAME_PART.test(service)) return `Resource ${n}: service must be 1 to 64 lowercase letters, digits or dashes`;
    if (typeof type !== "string" || !NAME_PART.test(type)) return `Resource ${n}: type must be 1 to 64 lowercase letters, digits or dashes`;
    const fact = factOf(item.fact, n);
    if (typeof fact === "string") return fact;
    items.push({ id, name, service, type, fact });
  }
  return items;
}

export function parseEstimateRequest(body: unknown): TEstimateRequest {
  if (!isObject(body)) {
    const message = "Send a JSON object with region and items";
    throw new ApiError(400, "VALIDATION_FAILED", message, { fields: {}, form: [message] });
  }
  const fields: Record<string, string[]> = {};
  const region = body.region;
  if (typeof region !== "string" || !REGION.test(region)) fields.region = ["Choose an AWS region, such as us-east-1"];
  const items = itemsOf(body.items);
  if (typeof items === "string") fields.items = [items];
  const first = Object.values(fields)[0];
  if (first || typeof items === "string") throw new ApiError(400, "VALIDATION_FAILED", first[0], { fields });
  return { region: region as string, items };
}
