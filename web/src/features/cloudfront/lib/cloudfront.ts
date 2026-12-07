import type { TStatus } from "@/components/console/StatusIndicator";
import type { TAccess } from "@/features/events/types";

import type { TGeo, TOrigin } from "../types";

export const distributionHref = (id: string) => `/cloudfront/distribution?id=${encodeURIComponent(id)}`;

export const statusType = (status: string): TStatus => (status === "Deployed" ? "success" : "pending");

export function geoText(g: TGeo): string {
  if (g.type === "none") return "None: every country";
  return g.type === "whitelist" ? `Only ${g.countries.join(", ")}` : `All but ${g.countries.join(", ")}`;
}

/** Whether the origin's bucket lets this distribution read: with OAC as the CloudFront service, without as anyone. */
export function accessText(o: TOrigin): { type: TStatus; text: string } | null {
  const a: TAccess = o.access;
  if (a === null) return null;
  if (a === "allowed") return { type: "success", text: o.oac ? "Lets this distribution read" : "Lets anyone read" };
  if (a === "refused") return { type: "error", text: o.oac ? "Refuses this distribution" : "Refuses anonymous reads: add an origin access control" };
  if (a === "missing") return { type: "error", text: "The bucket doesn't exist" };
  return { type: "info", text: o.oai ? "Legacy origin access identity: not checked" : "Not checked: a condition the console doesn't evaluate" };
}

/** "Hit", "Miss", "FunctionGeneratedResponse", "Error", from X-Cache. */
export const cacheOf = (headers: Record<string, string>) => (headers["x-cache"] ?? "").split(" ")[0] || null;

export const replyType = (status: number): TStatus => (status < 300 ? "success" : status < 400 ? "info" : "error");
