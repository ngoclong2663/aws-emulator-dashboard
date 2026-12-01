import { apiClient } from "@/lib/api-client";

import type { TCache, TCacheDetails, TCacheKind, TParameter, TParameterGroup, TSnapshot, TSubnetGroup, TUser, TUserGroup } from "../types";

const PATH: Record<TCacheKind, string> = { group: "groups", cluster: "clusters", serverless: "serverless" };

export const fetchCaches = () => apiClient.get<{ caches: TCache[] }>("/elasticache/caches");
export const fetchCache = (kind: TCacheKind, id: string) => apiClient.get<TCacheDetails>(`/elasticache/${PATH[kind]}/${encodeURIComponent(id)}`);
export const fetchSnapshots = () => apiClient.get<{ snapshots: TSnapshot[] }>("/elasticache/snapshots");
export const fetchSubnetGroups = () => apiClient.get<{ subnetGroups: TSubnetGroup[] }>("/elasticache/subnet-groups");
export const fetchParameterGroups = () => apiClient.get<{ parameterGroups: TParameterGroup[] }>("/elasticache/parameter-groups");
export const fetchParameters = (name: string) => apiClient.get<{ parameters: TParameter[] }>(`/elasticache/parameter-groups/${encodeURIComponent(name)}`);
export const fetchUsers = () => apiClient.get<{ users: TUser[]; groups: TUserGroup[] }>("/elasticache/users");
