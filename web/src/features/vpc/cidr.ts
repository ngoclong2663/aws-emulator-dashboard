/** IPv4 CIDR arithmetic. Mirrors backend/crates/vpc/src/domain/cidr.rs. */

export type TCidr = { base: number; prefix: number };

/** Host bits are cleared, as the emulator does (10.0.0.5/16 is 10.0.0.0/16). Null when malformed. */
export function parseCidr(text: string): TCidr | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(text);
  if (!match) return null;
  const [a, b, c, d, prefix] = match.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255) || prefix > 32) return null;
  const address = a * 2 ** 24 + b * 2 ** 16 + c * 2 ** 8 + d;
  const size = 2 ** (32 - prefix);
  return { base: Math.floor(address / size) * size, prefix };
}

export const cidrSize = ({ prefix }: TCidr) => 2 ** (32 - prefix);

export function formatCidr({ base, prefix }: TCidr): string {
  return `${[24, 16, 8, 0].map((shift) => Math.floor(base / 2 ** shift) % 256).join(".")}/${prefix}`;
}

export const overlaps = (a: TCidr, b: TCidr) => a.base < b.base + cidrSize(b) && b.base < a.base + cidrSize(a);
export const contains = (outer: TCidr, inner: TCidr) => inner.base >= outer.base && inner.base + cidrSize(inner) <= outer.base + cidrSize(outer);

/** The first free block of this size in the VPC's ranges, or null when full. */
export function nextFreeCidr(vpcCidrs: string[], used: string[], prefix: number): string | null {
  const taken = used.map(parseCidr).filter((c) => c !== null);
  for (const text of vpcCidrs) {
    const range = parseCidr(text);
    if (!range || prefix < range.prefix) continue;
    const step = 2 ** (32 - prefix);
    let base = range.base;
    while (base + step <= range.base + cidrSize(range)) {
      const candidate = { base, prefix };
      const clash = taken.find((t) => overlaps(t, candidate));
      if (!clash) return formatCidr(candidate);
      // Jump past the block in the way, aligned to the candidate size.
      base = Math.ceil((clash.base + cidrSize(clash)) / step) * step;
    }
  }
  return null;
}

/** Equal parts of a range: the three-tier template uses the first six sixteenths. */
export function splitCidr(text: string, extraBits: number, count: number): string[] {
  const range = parseCidr(text);
  if (!range) return [];
  const prefix = range.prefix + extraBits;
  return Array.from({ length: count }, (_, i) => formatCidr({ base: range.base + i * 2 ** (32 - prefix), prefix }));
}
