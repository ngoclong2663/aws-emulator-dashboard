import type { TCacheKind } from "./types";

export const cacheKeys = {
  all: ["elasticache"] as const,
  caches: () => [...cacheKeys.all, "caches"] as const,
  cache: (kind: TCacheKind, id: string) => [...cacheKeys.all, "cache", kind, id] as const,
  snapshots: () => [...cacheKeys.all, "snapshots"] as const,
  subnetGroups: () => [...cacheKeys.all, "subnet-groups"] as const,
  parameterGroups: () => [...cacheKeys.all, "parameter-groups"] as const,
  parameters: (name: string) => [...cacheKeys.all, "parameters", name] as const,
  users: () => [...cacheKeys.all, "users"] as const,
};
