import "server-only";

/** The SQL without comments and string literals, so names can be read from it. */
export function stripSql(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/'(?:[^']|'')*'/g, "''");
}

const unquote = (s: string) => s.replace(/^["`]|["`]$/g, "");

/** The tables a query reads (FROM and JOIN), as database and name. */
export function tablesRead(sql: string, database: string): { database: string; name: string }[] {
  const text = stripSql(sql);
  const out = new Map<string, { database: string; name: string }>();
  const ident = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|[A-Za-z_][A-Za-z0-9_]*)`;
  const re = new RegExp(String.raw`\b(?:from|join)\s+(${ident}(?:\s*\.\s*${ident}){0,2})`, "gi");
  for (const m of text.matchAll(re)) {
    const parts = m[1].split(/\s*\.\s*/).map(unquote);
    if (parts.length === 1 && /^(select|unnest|values|lateral)$/i.test(parts[0])) continue;
    const name = parts[parts.length - 1].toLowerCase();
    const db = (parts.length >= 2 ? parts[parts.length - 2] : database || "default").toLowerCase();
    out.set(`${db}.${name}`, { database: db, name });
  }
  return [...out.values()];
}

/** Whether the query's WHERE clause names one of these columns. */
export function filtersOn(sql: string, columns: string[]): boolean {
  const text = stripSql(sql).toLowerCase();
  const where = text.split(/\bwhere\b/).slice(1).join(" where ");
  if (!where) return false;
  return columns.some((c) => new RegExp(String.raw`(^|[^a-z0-9_])"?${c.toLowerCase()}"?\s*(=|in\b|between\b|<|>|like\b)`).test(where));
}
