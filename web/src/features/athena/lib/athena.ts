export const EDITOR_HREF = "/athena";
export const HISTORY_HREF = "/athena/history";
export const SAVED_HREF = "/athena/saved";
export const WORKGROUPS_HREF = "/athena/workgroups";
export const queryHref = (id: string) => `/athena/query?id=${encodeURIComponent(id)}`;
export const editorHref = (sql: string, database: string, workgroup?: string) =>
  `/athena?database=${encodeURIComponent(database)}&sql=${encodeURIComponent(sql)}${workgroup ? `&workgroup=${encodeURIComponent(workgroup)}` : ""}`;

/** Athena's on-demand price: $5 per TB scanned, rounded up to the megabyte, with a 10 MB minimum. */
export const PRICE_PER_TB = 5;
export const MIN_BILLED_BYTES = 10 * 1024 * 1024;

export function bytesText(n: number): string {
  if (n < 1024) return `${n.toLocaleString("en-US")} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function usdText(usd: number): string {
  if (usd === 0) return "$0";
  if (usd >= 0.01) return `$${usd.toFixed(2)}`;
  return `$${usd.toPrecision(2)}`;
}
