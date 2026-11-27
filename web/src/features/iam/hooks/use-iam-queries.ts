import { useQuery } from "@tanstack/react-query";

import { fetchPolicies, fetchPolicy, fetchRole, fetchRoles, fetchUser, fetchUsers } from "../api/iam-api";
import { iamKeys } from "../query-keys";
import type { TPolicyScope } from "../types";

export const useUsers = () => useQuery({ queryKey: iamKeys.users(), queryFn: fetchUsers });
export const useUser = (name: string) => useQuery({ queryKey: iamKeys.user(name), queryFn: () => fetchUser(name) });
export const useRoles = () => useQuery({ queryKey: iamKeys.roles(), queryFn: fetchRoles });
export const useRole = (name: string) => useQuery({ queryKey: iamKeys.role(name), queryFn: () => fetchRole(name) });
export const usePolicies = (scope: TPolicyScope, enabled = true) =>
  useQuery({ queryKey: iamKeys.policies(scope), queryFn: () => fetchPolicies(scope), enabled, staleTime: scope === "aws" ? 5 * 60_000 : 5_000 });
export const usePolicy = (arn: string) => useQuery({ queryKey: iamKeys.policy(arn), queryFn: () => fetchPolicy(arn), enabled: Boolean(arn) });
