import type { TEventsQuery } from "./schemas/cloudtrail-schemas";

export const cloudtrailKeys = {
  all: ["cloudtrail"] as const,
  events: (q: TEventsQuery) => [...cloudtrailKeys.all, "events", q] as const,
  event: (id: string) => [...cloudtrailKeys.all, "event", id] as const,
  trails: () => [...cloudtrailKeys.all, "trails"] as const,
  trail: (name: string) => [...cloudtrailKeys.all, "trail", name] as const,
};
