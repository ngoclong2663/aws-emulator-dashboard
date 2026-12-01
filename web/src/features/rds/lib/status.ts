import type { TStatus } from "@/components/console/StatusIndicator";

/** A database settles within 2 s in the emulator (measured), so pages poll only meanwhile. */
const SETTLED = ["available", "stopped", "failed", "inaccessible-encryption-credentials", "incompatible-network", "incompatible-parameters", "storage-full"];
export const isSettled = (status: string) => SETTLED.includes(status);

export function databaseStatus(status: string): TStatus {
  if (status === "available") return "success";
  if (status === "stopped") return "stopped";
  return isSettled(status) ? "error" : "pending";
}

/** "backing-up" → "Backing up". */
export const statusText = (status: string) => (status ? status[0].toUpperCase() + status.slice(1).replaceAll("-", " ") : "-");

export const databaseHref = (id: string, cluster: boolean) => `/rds/databases/${cluster ? "cluster" : "instance"}/${encodeURIComponent(id)}`;
export const parameterGroupHref = (name: string) => `/rds/parameter-groups/${encodeURIComponent(name)}`;

/** "shop-2026-12-01-0930", a name that is free unless it was used this minute. */
export const snapshotName = (id: string) => `${id}-${new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "")}`;
