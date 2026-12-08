import type { TCompliance } from "../types";

export const RULES_HREF = "/config";
export const RESOURCES_HREF = "/config/resources";
export const SETTINGS_HREF = "/config/settings";

export const ruleHref = (name: string) => `/config/rule?name=${encodeURIComponent(name)}`;
export const resourceHref = (type: string, id: string) => `/config/resource?type=${encodeURIComponent(type)}&id=${encodeURIComponent(id)}`;

export const COMPLIANCE_LABELS: Record<TCompliance, string> = {
  COMPLIANT: "Compliant",
  NON_COMPLIANT: "Noncompliant",
  INSUFFICIENT_DATA: "Insufficient data",
  NOT_APPLICABLE: "Not applicable",
};
