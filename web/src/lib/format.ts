const UNITS = ["B", "KiB", "MiB", "GiB"] as const;

/** 0 B, 512 B, 12.4 KiB, 20.0 MiB. One decimal above bytes. */
export function formatBytes(bytes: number): { value: string; unit: string } {
  if (bytes < 1024) return { value: String(bytes), unit: "B" };
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return { value: value.toFixed(1), unit: UNITS[unit] };
}

export function formatBytesText(bytes: number): string {
  const { value, unit } = formatBytes(bytes);
  return `${value} ${unit}`;
}

const numberFormat = new Intl.NumberFormat("en-US");
export function formatCount(value: number): string {
  return numberFormat.format(value);
}

/** 2026-11-27 14:05 in local time, for comparing rows. */
export function formatDateTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function pluralize(count: number, one: string, many = `${one}s`): string {
  return `${formatCount(count)} ${count === 1 ? one : many}`;
}
