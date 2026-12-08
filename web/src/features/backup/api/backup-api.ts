import { apiClient } from "@/lib/api-client";

import type { TBackupJobBody, TCopyBody, TLockBody, TPlanBody, TRestoreBody, TSelectionBody } from "../schemas/backup-schemas";
import type { TJob, TJobKind, TJobSummary, TPlan, TPlanSummary, TResource, TVault, TVaultDetail } from "../types";

export const fetchVaults = () => apiClient.get<{ vaults: TVault[] }>("/backup/vaults");
export const fetchVault = (name: string) => apiClient.get<TVaultDetail>("/backup/vaults/detail", { name });
export const fetchPlans = () => apiClient.get<{ plans: TPlanSummary[] }>("/backup/plans");
export const fetchPlan = (id: string) => apiClient.get<TPlan>("/backup/plans/detail", { id });
export const fetchJobs = (kind: TJobKind) => apiClient.get<{ jobs: TJobSummary[] }>("/backup/jobs", { kind });
export const fetchJob = (kind: TJobKind, id: string) => apiClient.get<TJob>("/backup/jobs/detail", { kind, id });
export const fetchResources = () => apiClient.get<{ resources: TResource[] }>("/backup/resources");

export const putVaultApi = (body: { name: string }) => apiClient.put<{ name: string }>("/backup/vaults", body);
export const deleteVaultApi = (name: string) => apiClient.delete<void>("/backup/vaults", { query: { name } });
export const lockVaultApi = (body: TLockBody) => apiClient.post<{ name: string }>("/backup/vaults/lock", body);
export const deletePointApi = ({ vault, arn }: { vault: string; arn: string }) => apiClient.delete<void>("/backup/recovery-points", { query: { vault, arn } });
export const putPlanApi = (body: TPlanBody) => apiClient.put<{ id: string }>("/backup/plans", body);
export const deletePlanApi = (id: string) => apiClient.delete<void>("/backup/plans", { query: { id } });
export const putSelectionApi = (body: TSelectionBody) => apiClient.put<{ id: string }>("/backup/selections", body);
export const deleteSelectionApi = ({ planId, id }: { planId: string; id: string }) => apiClient.delete<void>("/backup/selections", { query: { planId, id } });
export const startBackupApi = (body: TBackupJobBody) => apiClient.post<{ id: string; kind: TJobKind }>("/backup/jobs", body);
export const startRestoreApi = (body: TRestoreBody) => apiClient.post<{ id: string; kind: TJobKind }>("/backup/restores", body);
export const startCopyApi = (body: TCopyBody) => apiClient.post<{ id: string; kind: TJobKind }>("/backup/copies", body);
