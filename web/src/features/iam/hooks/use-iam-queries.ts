import { skipToken, useQuery } from "@tanstack/react-query";

import { fetchGroup, fetchGroups, fetchPolicies, fetchPolicy, fetchRole, fetchRoles, fetchUser, fetchUsers, fetchVersions, simulateApi } from "../api/iam-api";
import { iamKeys } from "../query-keys";
import type { TSimulateBody } from "../schemas/iam-schemas";
import type { TPolicyScope } from "../types";

export const useUsers = () => useQuery({ queryKey: iamKeys.users(), queryFn: fetchUsers });
export const useUser = (name: string) => useQuery({ queryKey: iamKeys.user(name), queryFn: () => fetchUser(name) });
/** `fresh`: read the list again on mount, for a picker in a dialog (the role may have just been made elsewhere). */
export const useRoles = (fresh = false) => useQuery({ queryKey: iamKeys.roles(), queryFn: fetchRoles, refetchOnMount: fresh ? "always" : true });
export const useRole = (name: string) => useQuery({ queryKey: iamKeys.role(name), queryFn: () => fetchRole(name) });
export const usePolicies = (scope: TPolicyScope, enabled = true) =>
  useQuery({ queryKey: iamKeys.policies(scope), queryFn: () => fetchPolicies(scope), enabled, staleTime: scope === "aws" ? 5 * 60_000 : 5_000 });
export const usePolicy = (arn: string) => useQuery({ queryKey: iamKeys.policy(arn), queryFn: () => fetchPolicy(arn), enabled: Boolean(arn) });
export const useGroups = () => useQuery({ queryKey: iamKeys.groups(), queryFn: fetchGroups });
export const useGroup = (name: string) => useQuery({ queryKey: iamKeys.group(name), queryFn: () => fetchGroup(name) });
export const useVersions = (arn: string) => useQuery({ queryKey: iamKeys.versions(arn), queryFn: () => fetchVersions(arn) });

/** A query, not a mutation: any IAM change refetches it, so a verdict never outlives the policies it came from. */
export const useSimulation = (body: TSimulateBody | null) =>
  useQuery({ queryKey: iamKeys.simulation(body), queryFn: body ? () => simulateApi(body) : skipToken, retry: false, staleTime: 0, gcTime: 0 });
