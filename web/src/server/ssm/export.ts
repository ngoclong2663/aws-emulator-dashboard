import "server-only";

import { GetParametersByPathCommand } from "@aws-sdk/client-ssm";

import type { TExport, TExportFormat } from "@/features/ssm/types";
import { getClients } from "@/server/emulator/clients";

type TEntry = { name: string; value: string };

/** `/app/dev/db-url` under `/app/dev` → `db-url`. */
export function relativeName(name: string, path: string): string {
  const base = path.replace(/\/+$/, "");
  const rest = base && name.startsWith(`${base}/`) ? name.slice(base.length) : name;
  return rest.replace(/^\/+/, "");
}

export function envName(relative: string): string {
  const name = relative.replace(/[^A-Za-z0-9]/g, "_").toUpperCase();
  return /^[0-9]/.test(name) ? `_${name}` : name;
}

/** Plain when safe, otherwise double-quoted with \ " $ ` and line breaks escaped. */
export function envValue(value: string): string {
  if (/^[A-Za-z0-9_./:@%+,=-]+$/.test(value)) return value;
  const escaped = value.replace(/[\\"$`]/g, (c) => `\\${c}`).replace(/\n/g, "\\n").replace(/\r/g, "\\r");
  return `"${escaped}"`;
}

export function toExport(entries: TEntry[], path: string, format: TExportFormat): TExport {
  const rows = entries.map((e) => ({ key: relativeName(e.name, path), value: e.value }));
  if (format === "json") {
    // Built by hand: a JavaScript object would reorder number-like keys.
    const lines = rows.map((r) => `  ${JSON.stringify(r.key)}: ${JSON.stringify(r.value)}`);
    return { content: lines.length ? `{\n${lines.join(",\n")}\n}\n` : "{}\n", count: rows.length, duplicates: [] };
  }
  const names = rows.map((r) => envName(r.key));
  const duplicates = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  return { content: rows.map((r, i) => `${names[i]}=${envValue(r.value)}\n`).join(""), count: rows.length, duplicates };
}

/** GetParametersByPath, decrypted, 10 per page (the AWS maximum). */
export async function exportParameters(path: string, format: TExportFormat): Promise<TExport> {
  const { ssm } = await getClients();
  const entries: TEntry[] = [];
  let token: string | undefined;
  do {
    const page = await ssm.send(new GetParametersByPathCommand({ Path: path, Recursive: true, WithDecryption: true, MaxResults: 10, NextToken: token }));
    entries.push(...(page.Parameters ?? []).map((p) => ({ name: p.Name ?? "", value: p.Value ?? "" })));
    token = page.NextToken;
  } while (token);
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return toExport(entries, path, format);
}
