import { apiClient } from "@/lib/api-client";

import type { TCreateDatabaseBody, TCreateSnapshotBody, TInstanceAction, TModifyInstanceBody, TRestoreSnapshotBody } from "../schemas/rds-schemas";
import type { TCluster, TClusterDetails, TInstance, TInstanceDetails, TOptions, TParameter, TParameterGroup, TSnapshot, TSubnetGroup } from "../types";

const instance = (id: string, suffix = "") => `/rds/instances/${encodeURIComponent(id)}${suffix}`;

export const fetchDatabases = () => apiClient.get<{ instances: TInstance[]; clusters: TCluster[] }>("/rds/databases");
export const fetchInstance = (id: string) => apiClient.get<TInstanceDetails>(instance(id));
export const fetchLog = (id: string, file: string) => apiClient.get<{ text: string }>(instance(id, "/log"), { file });
export const fetchCluster = (id: string) => apiClient.get<TClusterDetails>(`/rds/clusters/${encodeURIComponent(id)}`);
export const fetchSnapshots = () => apiClient.get<{ snapshots: TSnapshot[] }>("/rds/snapshots");
export const fetchSubnetGroups = () => apiClient.get<{ subnetGroups: TSubnetGroup[] }>("/rds/subnet-groups");
export const fetchParameterGroups = () => apiClient.get<{ parameterGroups: TParameterGroup[] }>("/rds/parameter-groups");
export const fetchParameters = (name: string) => apiClient.get<{ parameters: TParameter[] }>(`/rds/parameter-groups/${encodeURIComponent(name)}`);
export const fetchOptions = (engine: string, version: string) => apiClient.get<TOptions>("/rds/options", { engine, version });

export const createDatabaseApi = (body: TCreateDatabaseBody) => apiClient.post<{ id: string }>("/rds/databases", body);
export const modifyInstanceApi = (id: string, body: TModifyInstanceBody) => apiClient.request<void>(instance(id), "PATCH", body);
export const runActionApi = (id: string, action: TInstanceAction) => apiClient.post<void>(instance(id, "/actions"), { action });
/** An empty `finalSnapshot` deletes without one. */
export const deleteInstanceApi = (id: string, finalSnapshot: string) => apiClient.delete<void>(instance(id), { query: finalSnapshot ? { finalSnapshot } : { skipFinalSnapshot: "true" } });
export const createSnapshotApi = (body: TCreateSnapshotBody) => apiClient.post<{ id: string }>("/rds/snapshots", body);
export const deleteSnapshotApi = (id: string) => apiClient.delete<void>("/rds/snapshots", { query: { id } });
export const restoreSnapshotApi = (body: TRestoreSnapshotBody) => apiClient.post<{ id: string }>("/rds/snapshots/restore", body);
