import "server-only";

import type { AttributeValue } from "@aws-sdk/client-dynamodb";

import type { TAttributeValue, TItem } from "@/features/dynamodb/types";

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));

/** SDK AttributeValue → JSON-safe DynamoDB JSON (binary as base64). */
export function toWire(value: AttributeValue): TAttributeValue {
  if (value.S !== undefined) return { S: value.S };
  if (value.N !== undefined) return { N: value.N };
  if (value.B !== undefined) return { B: b64(value.B) };
  if (value.BOOL !== undefined) return { BOOL: value.BOOL };
  if (value.NULL !== undefined) return { NULL: true };
  if (value.SS !== undefined) return { SS: value.SS };
  if (value.NS !== undefined) return { NS: value.NS };
  if (value.BS !== undefined) return { BS: value.BS.map(b64) };
  if (value.L !== undefined) return { L: value.L.map(toWire) };
  if (value.M !== undefined) return { M: itemToWire(value.M) };
  return { NULL: true };
}

export function itemToWire(item: Record<string, AttributeValue>): TItem {
  return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, toWire(v)]));
}

/** DynamoDB JSON from the browser → SDK AttributeValue. */
export function fromWire(value: TAttributeValue): AttributeValue {
  if ("B" in value) return { B: bytes(value.B) };
  if ("BS" in value) return { BS: value.BS.map(bytes) };
  if ("L" in value) return { L: value.L.map(fromWire) };
  if ("M" in value) return { M: itemFromWire(value.M) };
  return value as AttributeValue;
}

export function itemFromWire(item: TItem): Record<string, AttributeValue> {
  return Object.fromEntries(Object.entries(item).map(([k, v]) => [k, fromWire(v)]));
}
