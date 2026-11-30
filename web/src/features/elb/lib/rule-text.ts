import type { TAction, TCondition, TRedirect } from "../types";
import { nameOfArn } from "./arn";

const SUBJECT: Record<string, string> = {
  "path-pattern": "path is",
  "host-header": "host is",
  "http-request-method": "method is",
  "query-string": "query has",
  "source-ip": "source IP is in",
};

export function conditionText(c: TCondition): string {
  const subject = c.field === "http-header" ? `header ${c.header ?? ""} is` : (SUBJECT[c.field] ?? `${c.field} is`);
  return `${c.regex ? subject.replace(/ is$/, " matches the regex") : subject} ${c.values.join(" or ")}`;
}

/** "#{host}" and the like mean "unchanged", so only what changes is named. */
function redirectText(r: TRedirect): string {
  const parts = [
    ["protocol", r.protocol, "#{protocol}"],
    ["host", r.host, "#{host}"],
    ["port", r.port, "#{port}"],
    ["path", r.path, "/#{path}"],
    ["query", r.query, "#{query}"],
  ].flatMap(([name, value, same]) => (value === same ? [] : [`${name} ${value || "(none)"}`]));
  return `Redirect (${r.statusCode})${parts.length ? ` to ${parts.join(", ")}` : ""}`;
}

/** Shares only appear when there is a choice. */
export function share(weight: number, all: { weight: number }[]): string | null {
  const total = all.reduce((sum, g) => sum + g.weight, 0);
  if (all.length < 2) return null;
  return total === 0 ? "0%" : `${Math.round((weight / total) * 100)}%`;
}

/** Forwarding is drawn with links, so the screens handle it themselves; this is the text form. */
export function actionText(a: TAction): string {
  if (a.redirect) return redirectText(a.redirect);
  if (a.fixedResponse) return `Return ${a.fixedResponse.statusCode}${a.fixedResponse.body ? ` "${a.fixedResponse.body}"` : ""}`;
  if (a.targetGroups.length) {
    return `Forward to ${a.targetGroups.map((g) => [nameOfArn(g.arn), share(g.weight, a.targetGroups)].filter(Boolean).join(" ")).join(", ")}`;
  }
  return a.type;
}
