import type { TStatus } from "@/components/console/StatusIndicator";
import { pluralize } from "@/lib/format";

import type { TCache, TCacheKind } from "../types";

const FAILED = ["create-failed", "restore-failed", "incompatible-network", "incompatible-parameters"];
/** Users and user groups are "active". */
const GOOD = ["available", "active"];
export const isSettled = (status: string) => GOOD.includes(status) || FAILED.includes(status);

export function cacheStatus(status: string): TStatus {
  if (GOOD.includes(status)) return "success";
  return FAILED.includes(status) ? "error" : "pending";
}

export const KIND_NAME: Record<TCacheKind, string> = { group: "Replication group", cluster: "Cluster", serverless: "Serverless" };
export const isCacheKind = (text: string): text is TCacheKind => text in KIND_NAME;

export const cacheHref = (kind: TCacheKind, id: string) => `/elasticache/caches/${kind}/${encodeURIComponent(id)}`;
export const parameterGroupHref = (name: string) => `/elasticache/parameter-groups/${encodeURIComponent(name)}`;

/** "2 shards, 4 nodes". */
export function sizeText(c: TCache): string {
  if (c.kind === "serverless") return "Grows by itself";
  const nodes = pluralize(c.nodeCount, "node");
  return c.clusterMode ? `${pluralize(c.shardCount, "shard")}, ${nodes}` : nodes;
}
