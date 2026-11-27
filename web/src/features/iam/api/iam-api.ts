import { apiClient } from "@/lib/api-client";

import type {
  TNewAccessKey,
  TPolicyDetails,
  TPolicyScope,
  TPolicySummary,
  TRoleDetails,
  TRoleSummary,
  TUserDetails,
  TUserSummary,
} from "../types";

export type TEntityKind = "users" | "roles";
const entity = (kind: TEntityKind, name: string) => `/iam/${kind}/${encodeURIComponent(name)}`;

export const fetchUsers = () => apiClient.get<{ users: TUserSummary[] }>("/iam/users");
export const fetchUser = (name: string) => apiClient.get<TUserDetails>(entity("users", name));
export const createUserApi = (body: { name: string; path: string }) => apiClient.post<{ name: string }>("/iam/users", body);
export const deleteUserApi = (name: string) => apiClient.delete<void>(entity("users", name));

export const fetchRoles = () => apiClient.get<{ roles: TRoleSummary[] }>("/iam/roles");
export const fetchRole = (name: string) => apiClient.get<TRoleDetails>(entity("roles", name));
export const createRoleApi = (body: { name: string; description: string; trustPolicy: string }) =>
  apiClient.post<{ name: string }>("/iam/roles", body);
export const deleteRoleApi = (name: string) => apiClient.delete<void>(entity("roles", name));

export const attachPoliciesApi = (kind: TEntityKind, name: string, policyArns: string[]) =>
  apiClient.post<void>(`${entity(kind, name)}/policies`, { policyArns });
export const detachPolicyApi = (kind: TEntityKind, name: string, policyArn: string) =>
  apiClient.delete<void>(`${entity(kind, name)}/policies`, { body: { policyArn } });

export const createAccessKeyApi = (user: string) => apiClient.post<TNewAccessKey>(`${entity("users", user)}/access-keys`);
export const updateAccessKeyApi = (user: string, keyId: string, status: "Active" | "Inactive") =>
  apiClient.request<void>(`${entity("users", user)}/access-keys/${encodeURIComponent(keyId)}`, "PATCH", { status });
export const deleteAccessKeyApi = (user: string, keyId: string) =>
  apiClient.delete<void>(`${entity("users", user)}/access-keys/${encodeURIComponent(keyId)}`);

export const fetchPolicies = (scope: TPolicyScope) => apiClient.get<{ policies: TPolicySummary[] }>("/iam/policies", { scope });
export const fetchPolicy = (arn: string) => apiClient.get<TPolicyDetails>("/iam/policies/detail", { arn });
export const createPolicyApi = (body: { name: string; description: string; document: string }) =>
  apiClient.post<{ arn: string }>("/iam/policies", body);
export const deletePolicyApi = (arn: string) => apiClient.delete<void>("/iam/policies/detail", { query: { arn } });
