export type TPair = { key: string; value: string };

/** The JSON the AWS console stores for key/value pairs. */
export function pairsToJson(pairs: TPair[]): string {
  const lines = pairs.map((p) => `${JSON.stringify(p.key)}:${JSON.stringify(p.value)}`);
  return `{${lines.join(",")}}`;
}

/** A flat JSON object of strings as pairs, or null when the text is anything else. */
export function jsonToPairs(text: string): TPair[] | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const entries = Object.entries(parsed);
    // Numbers, booleans and nested objects would come back as strings, so those stay plain text.
    if (!entries.every(([, value]) => typeof value === "string")) return null;
    return entries.map(([key, value]) => ({ key, value: value as string }));
  } catch {
    return null;
  }
}

export function pairsError(pairs: TPair[]): string | null {
  if (pairs.length === 0) return "Add at least one key";
  if (pairs.some((p) => p.key.trim() === "")) return "Every row needs a key";
  if (new Set(pairs.map((p) => p.key)).size !== pairs.length) return "Keys must be unique";
  return null;
}
