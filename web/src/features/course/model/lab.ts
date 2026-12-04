import { z } from "zod";

import { checkDesign } from "@/features/designer/model/checks";
import { COMPONENT_KINDS, optionSchemas, REGIONS, type TComponent, type TComponentKind, type TDesign } from "@/features/designer/model/design";

/**
 * Labs: a scenario and requirements, designed in the Architecture designer and graded there,
 * then graded again on the stack the learner deployed (read back as a design). The checks are a
 * small fixed vocabulary over a design, so both gradings are the same code.
 */

const kind = z.enum(COMPONENT_KINDS as [TComponentKind, ...TComponentKind[]]);
const optionValue = z.union([z.string(), z.number(), z.boolean()]);

/** Components of a kind, optionally with some options set: `{ "kind": "balancer", "where": { "scheme": "internet-facing" } }`. */
const selectorSchema = z.strictObject({ kind, where: z.record(z.string(), optionValue).optional() });
const pairSchema = z.strictObject({ from: selectorSchema, to: selectorSchema });

export const checkSchema = z.union([
  /** At least one such component. */
  z.strictObject({ has: selectorSchema }),
  /** How many such components. */
  z.strictObject({ count: selectorSchema.extend({ min: z.number().int().min(0).optional(), max: z.number().int().min(0).optional() }) }),
  /** Every such component (at least one) has these options. */
  z.strictObject({ option: selectorSchema.extend({ is: z.record(z.string(), optionValue) }) }),
  /** One connects to the other; with `each`, every `from` connects to one. */
  z.strictObject({ connected: pairSchema.extend({ each: z.boolean().optional() }) }),
  /** No `from` connects to a `to`. */
  z.strictObject({ notConnected: pairSchema }),
  /** A parameter holds the address of such a component. */
  z.strictObject({ refersTo: pairSchema }),
  /** Every such component (at least one) has a number option of at least this value. */
  z.strictObject({ atLeast: selectorSchema.extend({ option: z.string().min(1), value: z.number() }) }),
  /** Such components are spread over at least this many Availability Zones (an Auto Scaling group and a file system span both). */
  z.strictObject({ zones: selectorSchema.extend({ min: z.number().int().min(1).max(2) }) }),
  /** The designer finds no error in the design. */
  z.strictObject({ noProblems: z.literal(true) }),
  /** The design costs at most this many US dollars a month. */
  z.strictObject({ costAtMost: z.number().positive() }),
]);

export type TCheck = z.infer<typeof checkSchema>;
type TSelector = z.infer<typeof selectorSchema>;

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, "lowercase words joined by -");

export const labSchema = z.strictObject({
  /** At most 27 characters, so its design's name (`lab-<id>`, `exam-<id>`) fits the designer's 32. */
  id: slug.max(27),
  /** The unit it belongs to (it may come before the unit's lessons are written). */
  unit: z.number().int().min(0).max(99),
  title: z.string().min(1),
  tasks: z.array(z.string().regex(/^[1-4]\.[1-5]$/u)).min(1),
  /** About how long it takes, in minutes. */
  minutes: z.number().int().min(5).max(180),
  /** Markdown: the situation, as an exam question would set it. */
  scenario: z.string().min(1),
  region: z.enum(REGIONS),
  requirements: z.array(z.strictObject({ text: z.string().min(1), check: checkSchema, hint: z.string().min(1).optional() })).min(1),
  solution: z.strictObject({
    /** Markdown, shown once the design passes. */
    notes: z.string().min(1),
    /** A design that passes every requirement (the build checks it, apart from the cost). */
    design: z.unknown(),
  }),
  /** Set for a practical exam: a time limit, and no live ticks until it's graded. */
  practical: z.strictObject({ minutes: z.number().int().min(10).max(180) }).optional(),
  refs: z.array(z.url({ protocol: /^https$/u })).min(1),
  checkedOn: z.iso.date(),
});

export type TLab = Omit<z.infer<typeof labSchema>, "solution"> & { solution: { notes: string; design: TDesign } };

/** The check's selectors, for the loader to check that the options it names exist. */
export function selectorsOf(check: TCheck): (TSelector & { is?: Record<string, unknown> })[] {
  if ("has" in check) return [check.has];
  if ("count" in check) return [check.count];
  if ("option" in check) return [check.option];
  if ("atLeast" in check) return [{ kind: check.atLeast.kind, where: check.atLeast.where, is: { [check.atLeast.option]: check.atLeast.value } }];
  if ("zones" in check) return [check.zones];
  if ("connected" in check) return [check.connected.from, check.connected.to];
  if ("notConnected" in check) return [check.notConnected.from, check.notConnected.to];
  if ("refersTo" in check) return [check.refersTo.from, check.refersTo.to];
  return [];
}

/** Option names a selector uses that its kind doesn't have. */
export function unknownOptions(s: TSelector & { is?: Record<string, unknown> }): string[] {
  const known = Object.keys(optionSchemas[s.kind].shape);
  return [...Object.keys(s.where ?? {}), ...Object.keys(s.is ?? {})].filter((k) => !known.includes(k));
}

// --- Grading

export type TCheckStatus = "pass" | "fail" | "unknown";
export type TCheckResult = { status: TCheckStatus; detail: string | null };

/** The design's monthly cost as far as it's known: the total, or why there's none. */
export type TCostState = { total: number } | { pending: true } | { unavailable: string };

const matches = (c: TComponent, s: TSelector) => c.kind === s.kind && Object.entries(s.where ?? {}).every(([k, v]) => (c.options as Record<string, unknown>)[k] === v);

const KIND_WORDS: Record<TComponentKind, string> = {
  instance: "instance",
  balancer: "load balancer",
  database: "database",
  cache: "cache",
  bucket: "bucket",
  table: "table",
  queue: "queue",
  function: "function",
  bus: "event bus",
  parameter: "parameter",
  secret: "secret",
  group: "Auto Scaling group",
  topic: "topic",
  nat: "NAT gateway",
  cdn: "distribution",
  dns: "hosted zone",
  api: "HTTP API",
  efs: "file system",
  stream: "stream",
  key: "KMS key",
};
const plural = (n: number, s: TSelector) => `${n} ${KIND_WORDS[s.kind]}${n === 1 ? "" : "s"}`;
const usd = (n: number) => `$${n.toFixed(2)}`;

/** One requirement against a design. */
export function runCheck(check: TCheck, design: TDesign, cost: TCostState): TCheckResult {
  const all = design.components;
  const of = (s: TSelector) => all.filter((c) => matches(c, s));
  const linked = (from: TComponent, s: TSelector) => design.connections.some((k) => k.from === from.id && all.some((c) => c.id === k.to && matches(c, s)));
  const result = (ok: boolean, detail: string | null = null): TCheckResult => ({ status: ok ? "pass" : "fail", detail: ok ? null : detail });

  if ("has" in check) return result(of(check.has).length > 0, `No ${KIND_WORDS[check.has.kind]} like this yet.`);
  if ("count" in check) {
    const n = of(check.count).length;
    const { min = 0, max = Infinity } = check.count;
    return result(n >= min && n <= max, `${plural(n, check.count)} found.`);
  }
  if ("option" in check) {
    const found = of(check.option);
    if (found.length === 0) return result(false, `No ${KIND_WORDS[check.option.kind]} like this yet.`);
    const off = found.filter((c) => Object.entries(check.option.is).some(([k, v]) => (c.options as Record<string, unknown>)[k] !== v));
    return result(off.length === 0, `Not yet: ${off.map((c) => c.name).join(", ")}.`);
  }
  if ("atLeast" in check) {
    const { option, value } = check.atLeast;
    const found = of(check.atLeast);
    if (found.length === 0) return result(false, `No ${KIND_WORDS[check.atLeast.kind]} like this yet.`);
    const off = found.filter((c) => !(Number((c.options as Record<string, unknown>)[option]) >= value));
    return result(off.length === 0, `Not yet: ${off.map((c) => c.name).join(", ")}.`);
  }
  if ("zones" in check) {
    const found = of(check.zones);
    const zones = new Set(found.flatMap((c) => (c.kind === "instance" ? [c.options.zone] : c.kind === "group" || c.kind === "efs" || (c.kind === "nat" && c.options.perZone) ? ["a", "b"] : ["a"])));
    return result(zones.size >= check.zones.min, `${plural(found.length, check.zones)} in ${zones.size} zone${zones.size === 1 ? "" : "s"}.`);
  }
  if ("connected" in check) {
    const { from, to, each } = check.connected;
    const sources = of(from);
    if (sources.length === 0) return result(false, `No ${KIND_WORDS[from.kind]} like this yet.`);
    const missing = sources.filter((c) => !linked(c, to));
    return each ? result(missing.length === 0, `Not connected yet: ${missing.map((c) => c.name).join(", ")}.`) : result(missing.length < sources.length, "Not connected yet.");
  }
  if ("notConnected" in check) {
    const offenders = of(check.notConnected.from).filter((c) => linked(c, check.notConnected.to));
    return result(offenders.length === 0, `Connected: ${offenders.map((c) => c.name).join(", ")}.`);
  }
  if ("refersTo" in check) {
    const targets = new Set(of(check.refersTo.to).map((c) => c.id));
    return result(
      of(check.refersTo.from).some((c) => c.kind === "parameter" && c.options.refersTo !== null && targets.has(c.options.refersTo)),
      `No parameter holds a ${KIND_WORDS[check.refersTo.to.kind]}'s address yet.`,
    );
  }
  if ("noProblems" in check) {
    const errors = checkDesign(design).filter((p) => p.level === "error");
    return result(errors.length === 0, `${errors.length} problem${errors.length === 1 ? "" : "s"} to fix on the Design tab.`);
  }
  // costAtMost
  if ("pending" in cost) return { status: "unknown", detail: "Pricing…" };
  if ("unavailable" in cost) return { status: "unknown", detail: cost.unavailable };
  return result(cost.total <= check.costAtMost + 1e-9, `${usd(cost.total)} a month.`);
}

export type TGrade = { results: TCheckResult[]; passed: number; total: number; done: boolean };

export function gradeDesign(lab: Pick<TLab, "requirements">, design: TDesign, cost: TCostState): TGrade {
  const results = lab.requirements.map((r) => runCheck(r.check, design, cost));
  const passed = results.filter((r) => r.status === "pass").length;
  return { results, passed, total: results.length, done: passed === results.length };
}

export const hasCostCheck = (lab: Pick<TLab, "requirements">) => lab.requirements.some((r) => "costAtMost" in r.check);
