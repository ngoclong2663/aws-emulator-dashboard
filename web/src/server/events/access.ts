import "server-only";

import type { TAccess } from "@/features/events/types";

type TStatement = Record<string, unknown>;
/**
 * `actions`: lowercase, as SEND_TO_QUEUE or INVOKE_FUNCTION. `ruleArn`: the sender, matched by aws:SourceArn.
 * `service`: the sender's service principal (events.amazonaws.com when not given).
 */
export type TRequest = { resourceArn: string; ruleArn: string; accountId: string; actions: readonly string[]; service?: string };

/** The actions that let a rule send to a queue. */
export const SEND_TO_QUEUE = ["sqs:sendmessage", "sqs:*", "*"] as const;
/** The actions that let a rule call a function. */
export const INVOKE_FUNCTION = ["lambda:invokefunction", "lambda:*", "*"] as const;

const listOf = (value: unknown): string[] | null => {
  const all = Array.isArray(value) ? value : [value];
  return all.every((v) => typeof v === "string") ? all : null;
};
/** "*" and "?", as in IAM. */
const like = (pattern: string, text: string) =>
  new RegExp(`^${[...pattern].map((c) => (c === "*" ? "[^]*" : c === "?" ? "[^]" : c.replace(/[\\^$.|+()[\]{}/]/g, "\\$&"))).join("")}$`, "u").test(text);

/** null: something the console doesn't evaluate. */
function principal(statement: TStatement, r: TRequest): boolean | null {
  const p = statement.Principal;
  if (p === "*") return true;
  if (typeof p !== "object" || p === null) return null;
  const { Service: service, AWS: account } = p as TStatement;
  const services = service === undefined ? [] : listOf(service);
  const accounts = account === undefined ? [] : listOf(account);
  if (!services || !accounts) return null;
  return services.includes(r.service ?? "events.amazonaws.com") || accounts.includes("*");
}

function condition(statement: TStatement, r: TRequest): boolean | null {
  const all = statement.Condition;
  if (all === undefined) return true;
  if (typeof all !== "object" || all === null) return null;
  for (const [operator, tests] of Object.entries(all)) {
    if (typeof tests !== "object" || tests === null) return null;
    const wild = operator === "ArnEquals" || operator === "ArnLike" || operator === "StringLike";
    if (!wild && operator !== "StringEquals") return null;
    for (const [key, value] of Object.entries(tests as TStatement)) {
      const k = key.toLowerCase();
      const actual = k === "aws:sourcearn" ? r.ruleArn : k === "aws:sourceaccount" ? r.accountId : null;
      const wanted = listOf(value);
      if (actual === null || !wanted) return null;
      if (!wanted.some((w) => (wild ? like(w, actual) : w === actual))) return false;
    }
  }
  return true;
}

function applies(statement: TStatement, r: TRequest): boolean | null {
  if ("NotPrincipal" in statement || "NotAction" in statement || "NotResource" in statement) return null;
  const actions = listOf(statement.Action);
  const resources = statement.Resource === undefined ? ["*"] : listOf(statement.Resource);
  if (!actions || !resources) return null;
  if (!actions.some((a) => r.actions.includes(a.toLowerCase()))) return false;
  if (!resources.some((x) => like(x, r.resourceArn))) return false;
  const who = principal(statement, r);
  if (who === false) return false;
  const when = condition(statement, r);
  if (when === false) return false;
  return who === null || when === null ? null : true;
}

/** Whether a queue's, a function's or a key's policy lets a sender use it. Follows what the emulator enforces (measured: EventBridge and SNS). */
export function accessOf(policy: string | undefined, r: TRequest): TAccess {
  if (!policy) return "refused";
  let statements: unknown;
  try {
    statements = (JSON.parse(policy) as { Statement?: unknown } | null)?.Statement;
  } catch {
    return "unknown";
  }
  let unknown = false;
  let allowed = false;
  for (const statement of Array.isArray(statements) ? statements : [statements]) {
    if (typeof statement !== "object" || statement === null) return "unknown";
    const s = statement as TStatement;
    const result = applies(s, r);
    if (result === null) unknown = true;
    else if (result && s.Effect === "Deny") return "refused";
    else if (result && s.Effect === "Allow") allowed = true;
  }
  return unknown ? "unknown" : allowed ? "allowed" : "refused";
}
