import type { TAttributeValue, TItem, TKeyAttribute } from "../types";

type TPlain = string | number | boolean | null | TPlain[] | { [key: string]: TPlain };

/** True when the value (or anything inside it) can't be shown as plain JSON: sets and binary. */
export function needsDynamoJson(value: TAttributeValue): boolean {
  if ("SS" in value || "NS" in value || "BS" in value || "B" in value) return true;
  if ("L" in value) return value.L.some(needsDynamoJson);
  if ("M" in value) return Object.values(value.M).some(needsDynamoJson);
  return false;
}

export function itemNeedsDynamoJson(item: TItem): boolean {
  return Object.values(item).some(needsDynamoJson);
}

/** DynamoDB JSON → plain JSON. Numbers that a JS number can't hold exactly stay strings. */
export function toPlain(value: TAttributeValue): TPlain {
  if ("S" in value) return value.S;
  if ("N" in value) {
    const n = Number(value.N);
    return Number.isFinite(n) && String(n) === value.N.replace(/^\+/, "") ? n : value.N;
  }
  if ("BOOL" in value) return value.BOOL;
  if ("NULL" in value) return null;
  if ("L" in value) return value.L.map(toPlain);
  if ("M" in value) return itemToPlain(value.M);
  if ("SS" in value) return value.SS;
  if ("NS" in value) return value.NS.map(Number);
  if ("BS" in value) return value.BS;
  return value.B;
}

export function itemToPlain(item: TItem): { [key: string]: TPlain } {
  return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, toPlain(v)]));
}

/** Plain JSON → DynamoDB JSON. Strings become S, numbers N, arrays L, objects M. */
export function fromPlain(value: unknown, path = "item"): TAttributeValue {
  if (value === null) return { NULL: true };
  if (typeof value === "string") return { S: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`${path} is not a finite number`);
    return { N: String(value) };
  }
  if (typeof value === "boolean") return { BOOL: value };
  if (Array.isArray(value)) return { L: value.map((v, i) => fromPlain(v, `${path}[${i}]`)) };
  if (typeof value === "object") {
    return { M: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromPlain(v, `${path}.${k}`)])) };
  }
  throw new Error(`${path} has an unsupported value`);
}

export function itemFromPlain(value: unknown): TItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("An item must be a JSON object");
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromPlain(v, k)]));
}

/** Short text for a table cell. */
export function formatCell(value: TAttributeValue | undefined): string {
  if (!value) return "";
  if ("S" in value) return value.S;
  if ("N" in value) return value.N;
  if ("BOOL" in value) return String(value.BOOL);
  if ("NULL" in value) return "null";
  if ("B" in value) return `Binary (${Math.floor((value.B.length * 3) / 4)} bytes)`;
  if ("SS" in value) return JSON.stringify(value.SS);
  if ("NS" in value) return `[${value.NS.join(", ")}]`;
  if ("BS" in value) return `Binary set (${value.BS.length})`;
  return JSON.stringify(toPlain(value));
}

/** The attribute type letters shown next to a key, e.g. "String". */
export const KEY_TYPE_LABEL: Record<TKeyAttribute["type"], string> = { S: "String", N: "Number", B: "Binary" };

/** The primary key of an item, as DynamoDB JSON. */
export function keyOf(item: TItem, keys: (TKeyAttribute | null)[]): TItem {
  const result: TItem = {};
  for (const key of keys) {
    if (key && item[key.name]) result[key.name] = item[key.name];
  }
  return result;
}

/** A stable string id for an item's key (for React keys and selection). */
export function keyId(item: TItem, keys: (TKeyAttribute | null)[]): string {
  return JSON.stringify(keys.filter(Boolean).map((k) => item[k!.name] ?? null));
}

/** Column order: key attributes first, then other attributes as they first appear. */
export function columnsFor(items: TItem[], keys: (TKeyAttribute | null)[], max = 10): { columns: string[]; hidden: number } {
  const keyNames = keys.filter(Boolean).map((k) => k!.name);
  const others: string[] = [];
  for (const item of items) {
    for (const name of Object.keys(item)) {
      if (!keyNames.includes(name) && !others.includes(name)) others.push(name);
    }
  }
  return { columns: [...keyNames, ...others.slice(0, max)], hidden: Math.max(others.length - max, 0) };
}
