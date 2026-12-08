import type { TJobKind } from "./types";

export const backupKeys = {
  all: ["backup"] as const,
  vaults: () => [...backupKeys.all, "vaults"] as const,
  vault: (name: string) => [...backupKeys.all, "vault", name] as const,
  plans: () => [...backupKeys.all, "plans"] as const,
  plan: (id: string) => [...backupKeys.all, "plan", id] as const,
  jobs: (kind: TJobKind) => [...backupKeys.all, "jobs", kind] as const,
  job: (kind: TJobKind, id: string) => [...backupKeys.all, "job", kind, id] as const,
  resources: () => [...backupKeys.all, "resources"] as const,
};
