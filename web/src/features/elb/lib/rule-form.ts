import { conditionProblem, conditionsProblem, type TConditionInput } from "../schemas/rule-schemas";
import type { TCondition } from "../types";

/** One value per line. The key is for React: rows can be removed. */
export type TConditionForm = { key: number; field: string; header: string; text: string };

export const CONDITION_FIELDS = [
  { value: "path-pattern", label: "Path", example: "/api/*" },
  { value: "host-header", label: "Host", example: "api.my-app.test" },
  { value: "http-header", label: "HTTP header", example: "*Mobile*" },
  { value: "http-request-method", label: "Method", example: "POST" },
  { value: "query-string", label: "Query string", example: "version=2" },
  { value: "source-ip", label: "Source IP", example: "10.0.0.0/8" },
];

/** AWS ignores case here; the emulator doesn't (measured), so a rule can behave differently. */
export const CASE_DIFFERS = ["http-header", "query-string"];

let nextKey = 0;
export const newCondition = (field: string): TConditionForm => ({ key: (nextKey += 1), field, header: "", text: "" });
export const toConditionForm = (c: TCondition): TConditionForm => ({ ...newCondition(c.field), header: c.header ?? "", text: c.values.join("\n") });

/** A header's value may start or end with a space; nothing else may. */
const lines = (text: string, field: string) => text.split("\n").map((l) => (field === "http-header" ? l : l.trim())).filter((l) => l.trim() !== "");
export const toCondition = (f: TConditionForm): TConditionInput => ({ field: f.field, header: f.field === "http-header" ? f.header.trim() : "", values: lines(f.text, f.field) });

export type TRuleErrors = { rows: Record<number, string>; conditions?: string; action?: string; priority?: string };

/** Each condition's own problem, or what is wrong with them together. */
export function conditionErrors(forms: TConditionForm[]): Pick<TRuleErrors, "rows" | "conditions"> {
  const rows: Record<number, string> = {};
  for (const f of forms) {
    const problem = conditionProblem(toCondition(f));
    if (problem) rows[f.key] = problem;
  }
  return Object.keys(rows).length ? { rows } : { rows, conditions: conditionsProblem(forms.map(toCondition)) ?? undefined };
}
