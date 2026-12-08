import { apiClient } from "@/lib/api-client";

import type {
  TCapacityBody,
  TCompleteHookBody,
  TExecutePolicyBody,
  TGroupBody,
  THealthBody,
  THookBody,
  TPolicyBody,
  TProcessesBody,
  TRefreshBody,
  TScheduledBody,
  TStandbyBody,
  TTerminateBody,
} from "../schemas/autoscaling-schemas";
import type { TGroup, TGroupDetails } from "../types";

export const fetchGroups = () => apiClient.get<{ groups: TGroup[] }>("/autoscaling/groups");
export const fetchGroup = (name: string) => apiClient.get<TGroupDetails>("/autoscaling/groups/detail", { name });
export const putGroupApi = (body: TGroupBody) => apiClient.put<{ name: string }>("/autoscaling/groups", body);
export const deleteGroupApi = (name: string, force: boolean) => apiClient.delete<void>("/autoscaling/groups", { query: { name, force: String(force) } });
export const setCapacityApi = (body: TCapacityBody) => apiClient.post<{ desired: number }>("/autoscaling/groups/capacity", body);
export const setProcessesApi = (body: TProcessesBody) => apiClient.post<{ suspended: boolean }>("/autoscaling/groups/processes", body);
export const startRefreshApi = (body: TRefreshBody) => apiClient.post<{ id: string }>("/autoscaling/groups/refresh", body);
export const cancelRefreshApi = (name: string) => apiClient.delete<{ id: string }>("/autoscaling/groups/refresh", { query: { name } });
export const setHealthApi = (body: THealthBody) => apiClient.post<{ instanceId: string }>("/autoscaling/instances/health", body);
export const terminateApi = (body: TTerminateBody) => apiClient.post<{ instanceId: string }>("/autoscaling/instances/terminate", body);
export const standbyApi = (body: TStandbyBody) => apiClient.post<{ instanceIds: string[] }>("/autoscaling/instances/standby", body);
export const putPolicyApi = (body: TPolicyBody) => apiClient.put<{ name: string; arn: string }>("/autoscaling/policies", body);
export const deletePolicyApi = (group: string, name: string) => apiClient.delete<void>("/autoscaling/policies", { query: { group, name } });
export const executePolicyApi = (body: TExecutePolicyBody) => apiClient.post<{ policy: string }>("/autoscaling/policies/execute", body);
export const putScheduledApi = (body: TScheduledBody) => apiClient.put<{ name: string }>("/autoscaling/scheduled-actions", body);
export const deleteScheduledApi = (group: string, name: string) => apiClient.delete<void>("/autoscaling/scheduled-actions", { query: { group, name } });
export const putHookApi = (body: THookBody) => apiClient.put<{ name: string }>("/autoscaling/lifecycle-hooks", body);
export const deleteHookApi = (group: string, name: string) => apiClient.delete<void>("/autoscaling/lifecycle-hooks", { query: { group, name } });
export const completeHookApi = (body: TCompleteHookBody) => apiClient.post<{ instanceId: string }>("/autoscaling/lifecycle-hooks/complete", body);
