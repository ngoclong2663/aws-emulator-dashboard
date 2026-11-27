import type { TPolicyScope } from "./types";

export const iamKeys = {
  all: ["iam"] as const,
  users: () => [...iamKeys.all, "users"] as const,
  user: (name: string) => [...iamKeys.all, "user", name] as const,
  roles: () => [...iamKeys.all, "roles"] as const,
  role: (name: string) => [...iamKeys.all, "role", name] as const,
  policies: (scope: TPolicyScope) => [...iamKeys.all, "policies", scope] as const,
  policy: (arn: string) => [...iamKeys.all, "policy", arn] as const,
};
