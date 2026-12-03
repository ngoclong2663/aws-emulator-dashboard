/** How the cost estimate reads on the page. */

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
