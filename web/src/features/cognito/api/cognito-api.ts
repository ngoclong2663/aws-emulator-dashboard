import { apiClient } from "@/lib/api-client";

import type {
  TClientBody,
  TCredentialsBody,
  TDomainBody,
  TGroupBody,
  TIdentityPoolBody,
  TResourceServerBody,
  TSignInBody,
  TTriggerPermissionBody,
  TUserActionBody,
  TUserBody,
  TUserPoolBody,
} from "../schemas/cognito-schemas";
import type { TCredentialsResult, TIdentityPool, TIdentityPoolSummary, TPoolUser, TSignInResult, TUserPool, TUserPoolSummary } from "../types";

export const fetchPools = () => apiClient.get<{ pools: TUserPoolSummary[] }>("/cognito/user-pools");
export const fetchPool = (id: string) => apiClient.get<TUserPool>("/cognito/user-pools/detail", { id });
export const fetchUsers = (poolId: string, filter: string) => apiClient.get<{ users: TPoolUser[] }>("/cognito/users", { poolId, filter });
export const fetchIdentityPools = () => apiClient.get<{ pools: TIdentityPoolSummary[] }>("/cognito/identity-pools");
export const fetchIdentityPool = (id: string) => apiClient.get<TIdentityPool>("/cognito/identity-pools/detail", { id });

export const signInApi = (body: TSignInBody) => apiClient.post<TSignInResult>("/cognito/sign-in", body);
export const credentialsApi = (body: TCredentialsBody) => apiClient.post<TCredentialsResult>("/cognito/credentials", body);

export const putPoolApi = (body: TUserPoolBody) => apiClient.put<{ id: string }>("/cognito/user-pools", body);
export const deletePoolApi = (id: string) => apiClient.delete<void>("/cognito/user-pools", { query: { id } });
export const putClientApi = (body: TClientBody) => apiClient.put<{ id: string }>("/cognito/clients", body);
export const deleteClientApi = ({ poolId, id }: { poolId: string; id: string }) => apiClient.delete<void>("/cognito/clients", { query: { poolId, id } });
export const putUserApi = (body: TUserBody) => apiClient.put<{ username: string }>("/cognito/users", body);
export const deleteUserApi = ({ poolId, username }: { poolId: string; username: string }) => apiClient.delete<void>("/cognito/users", { query: { poolId, username } });
export const userActionApi = (body: TUserActionBody) => apiClient.post<void>("/cognito/users/action", body);
export const putGroupApi = (body: TGroupBody) => apiClient.put<{ name: string }>("/cognito/groups", body);
export const deleteGroupApi = ({ poolId, name }: { poolId: string; name: string }) => apiClient.delete<void>("/cognito/groups", { query: { poolId, name } });
export const putDomainApi = (body: TDomainBody) => apiClient.put<{ domain: string; tokenUrl: string }>("/cognito/domain", body);
export const deleteDomainApi = (body: TDomainBody) => apiClient.delete<void>("/cognito/domain", { query: body });
export const putResourceServerApi = (body: TResourceServerBody) => apiClient.put<{ identifier: string }>("/cognito/resource-servers", body);
export const deleteResourceServerApi = ({ poolId, identifier }: { poolId: string; identifier: string }) => apiClient.delete<void>("/cognito/resource-servers", { query: { poolId, identifier } });
export const putIdentityPoolApi = (body: TIdentityPoolBody) => apiClient.put<{ id: string }>("/cognito/identity-pools", body);
export const deleteIdentityPoolApi = (id: string) => apiClient.delete<void>("/cognito/identity-pools", { query: { id } });
export const allowTriggerApi = (body: TTriggerPermissionBody) => apiClient.post<{ statementId: string; sourceArn: string }>("/cognito/trigger-permission", body);
