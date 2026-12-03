/**
 * A small HCL writer: blocks, attributes and comments, laid out as `terraform fmt` does (two
 * spaces, the `=` of neighbouring one-line attributes aligned), so the files pass `fmt -check`.
 */

export type THclItem =
  | { kind: "attr"; key: string; value: string }
  | { kind: "block"; type: string; labels: string[]; body: THclItem[] }
  | { kind: "comment"; text: string }
  | { kind: "blank" };

/** An attribute; `value` is an HCL expression, written as is (see `str` for a string). */
export const attr = (key: string, value: string): THclItem => ({ kind: "attr", key, value });
export const block = (type: string, labels: string[], body: THclItem[]): THclItem => ({ kind: "block", type, labels, body });
export const comment = (text: string): THclItem => ({ kind: "comment", text });
export const blank: THclItem = { kind: "blank" };

/** A quoted HCL string: escapes quotes, backslashes, new lines and template sequences. */
export function str(value: string): string {
  const escaped = value
    .replace(/\\/gu, "\\\\")
    .replace(/"/gu, '\\"')
    .replace(/\n/gu, "\\n")
    .replace(/\r/gu, "\\r")
    .replace(/\t/gu, "\\t")
    // A function: in a replacement string "$$" stands for one "$".
    .replace(/\$\{/gu, () => "$${")
    .replace(/%\{/gu, "%%{");
  return `"${escaped}"`;
}

/** A list of expressions on one line: ["a", "b"]. */
export const list = (values: string[]) => `[${values.join(", ")}]`;

/** An object of expressions on one line: { a = 1, b = "x" }. Keys that aren't identifiers are quoted. */
export const object = (entries: [string, string][]) =>
  entries.length ? `{ ${entries.map(([k, v]) => `${/^[A-Za-z_][A-Za-z0-9_-]*$/u.test(k) ? k : str(k)} = ${v}`).join(", ")} }` : "{}";

/** A heredoc (`<<-TAG`), its lines indented under the attribute: Terraform strips the common indent. */
export const heredoc = (tag: string, text: string) => `<<-${tag}\n${text.split("\n").map((line) => (line ? `  ${line}` : "")).join("\n")}\n${tag}`;

/** A Terraform name for a resource: "shop-web-1" → "shop_web_1". */
export const ident = (name: string) => name.replace(/[^A-Za-z0-9_]/gu, "_").replace(/^([0-9])/u, "_$1");

function render(items: THclItem[], depth: number): string[] {
  const pad = "  ".repeat(depth);
  const out: string[] = [];
  let run: { key: string; value: string }[] = [];
  const flush = () => {
    const width = Math.max(0, ...run.map((a) => a.key.length));
    for (const a of run) {
      const [first, ...rest] = a.value.split("\n");
      out.push(`${pad}${a.key.padEnd(width)} = ${first}`, ...rest.map((line) => (line ? `${pad}${line}` : "")));
    }
    run = [];
  };
  for (const item of items) {
    if (item.kind === "attr") {
      run.push({ key: item.key, value: item.value });
      // A multi-line value (a heredoc) is aligned with the attributes before it, and ends their run, as in terraform fmt.
      if (item.value.includes("\n")) flush();
      continue;
    }
    flush();
    if (item.kind === "blank") out.push("");
    else if (item.kind === "comment") out.push(...item.text.split("\n").map((line) => `${pad}#${line ? ` ${line}` : ""}`));
    else {
      const head = [item.type, ...item.labels.map((l) => str(l))].join(" ");
      if (item.body.length === 0) out.push(`${pad}${head} {}`);
      else out.push(`${pad}${head} {`, ...render(item.body, depth + 1), `${pad}}`);
    }
  }
  flush();
  return out;
}

/** Top-level items, a blank line between blocks. */
export function hcl(items: THclItem[]): string {
  const spaced: THclItem[] = [];
  items.forEach((item, i) => {
    const prev = items[i - 1];
    if (i > 0 && item.kind !== "blank" && prev?.kind !== "blank" && !(prev?.kind === "comment" && item.kind !== "comment") && (item.kind === "block" || item.kind === "comment")) spaced.push(blank);
    spaced.push(item);
  });
  return `${render(spaced, 0).join("\n")}\n`;
}
