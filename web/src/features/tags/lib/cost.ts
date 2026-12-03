/** How the cost estimate reads on the page. */
import type { TCostCharges, TCostLine, TCostRate } from "../types";
import { typeLabel } from "./labels";

/** "1234.5" → "$1,234.50"; "70.91" → "$70.91". */
export function money(amount: string): string {
  const [whole, cents = "00"] = amount.split(".");
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/gu, ",")}.${cents.padEnd(2, "0")}`;
}

/** "hours" → "hour", "events (64 KB)" → "event (64 KB)", "GB" stays. */
export const singular = (unit: string) => unit.replace(/s(?=$| \()/u, "");

/** At least cents: 0.4 → "0.40", 0.0104 stays "0.0104". */
const dollars = (n: number) => (Number.isInteger(Math.round(n * 1e6) / 1e4) ? n.toFixed(2) : String(n));

/** A price per unit: tiny prices per million ("$0.40 per 1M requests"), others per unit ("$0.0104 per hour"). */
export function perUnit(price: string, unit: string): string {
  const n = Number(price);
  if (n > 0 && n < 0.0001) return `$${dollars(Number((n * 1e6).toPrecision(6)))} per 1M ${unit}`;
  return `$${dollars(n)} per ${singular(unit)}`;
}

/** "1460" "node-hours" → "1,460 node-hours". */
export const usage = (quantity: string, unit: string) => `${Number(quantity).toLocaleString("en-US", { maximumFractionDigits: 6 })} ${unit}`;

/** A priced resource as the cost report shows it: from a tag's resources or from a design. */
export type TCostRow = TCostCharges & { key: string; name: string; type: string; href: string | null };
export type TCostLineRow = { key: string; row: TCostRow; line: TCostLine; first: boolean };
export type TCostRateRow = { key: string; row: TCostRow; rate: TCostRate };

/** The report's parts: monthly lines, per-use prices, what is free ("Subnet (4)") and what isn't priced. */
export function costView(rows: TCostRow[]) {
  const lines: TCostLineRow[] = rows.flatMap((row) => row.lines.map((line, i) => ({ key: `${row.key}#${i}`, row, line, first: i === 0 })));
  const rates: TCostRateRow[] = rows.flatMap((row) => row.perUse.map((rate, i) => ({ key: `${row.key}#${i}`, row, rate })));
  const counts = new Map<string, number>();
  for (const row of rows.filter((r) => r.charge === "free")) counts.set(typeLabel(row.type), (counts.get(typeLabel(row.type)) ?? 0) + 1);
  const free = [...counts.entries()].map(([label, n]) => (n > 1 ? `${label} (${n})` : label));
  const unpriced = rows.filter((r) => r.charge === "unpriced");
  return { lines, rates, free, unpriced };
}
