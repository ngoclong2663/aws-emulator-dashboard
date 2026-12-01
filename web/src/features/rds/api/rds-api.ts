import { apiClient } from "@/lib/api-client";

import type { TCluster, TClusterDetails, TInstance, TInstanceDetails, TParameter, TParameterGroup, TSnapshot, TSubnetGroup } from "../types";

const instance = (id: string, suffix = "") => `/rds/instances/${encodeURIComponent(id)}${suffix}`;

export const fetchDatabases = () => apiClient.get<{ instances: TInstance[]; clusters: TCluster[] }>("/rds/databases");
export const fetchInstance = (id: string) => apiClient.get<TInstanceDetails>(instance(id));
export const fetchLog = (id: string, file: string) => apiClient.get<{ text: string }>(instance(id, "/log"), { file });
export const fetchCluster = (id: string) => apiClient.get<TClusterDetails>(`/rds/clusters/${encodeURIComponent(id)}`);
export const fetchSnapshots = () => apiClient.get<{ snapshots: TSnapshot[] }>("/rds/snapshots");
export const fetchSubnetGroups = () => apiClient.get<{ subnetGroups: TSubnetGroup[] }>("/rds/subnet-groups");
export const fetchParameterGroups = () => apiClient.get<{ parameterGroups: TParameterGroup[] }>("/rds/parameter-groups");
export const fetchParameters = (name: string) => apiClient.get<{ parameters: TParameter[] }>(`/rds/parameter-groups/${encodeURIComponent(name)}`);
