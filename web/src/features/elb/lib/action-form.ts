import { actionSchema, redirectsToItself, type TActionBody } from "../schemas/elb-schemas";
import type { TAction } from "../types";

export type TActionForm = {
  type: "forward" | "fixed-response" | "redirect";
  groups: { arn: string; weight: string }[];
  fixed: { statusCode: string; contentType: string; body: string };
  /** An empty field means "unchanged". */
  redirect: { protocol: string; host: string; port: string; path: string; query: string; keepQuery: boolean; statusCode: string };
};

export const EMPTY_ACTION: TActionForm = {
  type: "forward",
  groups: [{ arn: "", weight: "1" }],
  fixed: { statusCode: "404", contentType: "text/plain", body: "" },
  redirect: { protocol: "HTTPS", host: "", port: "443", path: "", query: "", keepQuery: true, statusCode: "301" },
};

const blank = (value: string, same: string) => (value === same ? "" : value);

export function toForm(a: TAction | undefined): TActionForm {
  if (a?.fixedResponse) {
    const { statusCode, contentType, body } = a.fixedResponse;
    return { ...EMPTY_ACTION, type: "fixed-response", fixed: { statusCode, contentType: contentType ?? "text/plain", body: body ?? "" } };
  }
  if (a?.redirect) {
    const r = a.redirect;
    const keepQuery = r.query === "#{query}";
    const redirect = { protocol: r.protocol, host: blank(r.host, "#{host}"), port: blank(r.port, "#{port}"), path: blank(r.path, "/#{path}"), query: keepQuery ? "" : r.query, keepQuery, statusCode: r.statusCode };
    return { ...EMPTY_ACTION, type: "redirect", redirect };
  }
  return a?.targetGroups.length ? { ...EMPTY_ACTION, groups: a.targetGroups.map((g) => ({ arn: g.arn, weight: String(g.weight) })) } : EMPTY_ACTION;
}

export function toBody(f: TActionForm): Partial<TActionBody> {
  if (f.type === "fixed-response") return { type: f.type, ...f.fixed, statusCode: f.fixed.statusCode.trim() };
  if (f.type === "redirect") {
    const { redirect: r } = f;
    return {
      type: f.type,
      protocol: r.protocol,
      host: r.host.trim() || "#{host}",
      port: r.port.trim() || "#{port}",
      path: r.path.trim() || "/#{path}",
      query: r.keepQuery ? "#{query}" : r.query.trim(),
      statusCode: r.statusCode,
    };
  }
  return { type: f.type, targetGroups: f.groups.map((g) => ({ arn: g.arn, weight: g.weight.trim() === "" ? NaN : Number(g.weight) })) };
}

/** What is wrong with it on a listener with this port, or null. */
export function formProblem(f: TActionForm, port: number): string | null {
  const body = toBody(f);
  // A number field can hold nothing, which isn't a weight.
  if (f.type === "forward" && body.targetGroups?.some((g) => Number.isNaN(g.weight))) return "Weight: 0–999";
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return parsed.error.issues[0]?.message ?? "Check the action";
  return redirectsToItself(parsed.data, port) ? "This redirects to itself" : null;
}
