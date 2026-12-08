import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { dynamodbKeys } from "@/features/dynamodb/query-keys";

import {
  deletePlanApi,
  deletePointApi,
  deleteSelectionApi,
  deleteVaultApi,
  fetchJob,
  fetchJobs,
  fetchPlan,
  fetchPlans,
  fetchResources,
  fetchVault,
  fetchVaults,
  lockVaultApi,
  putPlanApi,
  putSelectionApi,
  putVaultApi,
  startBackupApi,
  startCopyApi,
  startRestoreApi,
} from "../api/backup-api";
import { backupKeys } from "../query-keys";
import type { TJobKind } from "../types";

const running = (state: string | undefined) => state === "CREATED" || state === "PENDING" || state === "RUNNING";

export const useVaults = () => useQuery({ queryKey: backupKeys.vaults(), queryFn: fetchVaults });
export const useVault = (name: string) => useQuery({ queryKey: backupKeys.vault(name), queryFn: () => fetchVault(name), enabled: Boolean(name) });
export const usePlans = () => useQuery({ queryKey: backupKeys.plans(), queryFn: fetchPlans });
export const usePlan = (id: string) => useQuery({ queryKey: backupKeys.plan(id), queryFn: () => fetchPlan(id), enabled: Boolean(id) });
export const useJobs = (kind: TJobKind) =>
  useQuery({ queryKey: backupKeys.jobs(kind), queryFn: () => fetchJobs(kind), refetchInterval: (q) => (q.state.data?.jobs.some((j) => running(j.state)) ? 2000 : false) });
export const useJob = (kind: TJobKind, id: string) =>
  useQuery({ queryKey: backupKeys.job(kind, id), queryFn: () => fetchJob(kind, id), enabled: Boolean(id), refetchInterval: (q) => (running(q.state.data?.state) ? 1500 : false) });
export const useResources = () => useQuery({ queryKey: backupKeys.resources(), queryFn: fetchResources });

/** A restore makes a DynamoDB table: refresh those pages too. */
function useBackupMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: backupKeys.all }), client.invalidateQueries({ queryKey: dynamodbKeys.all })]),
  });
}

export const usePutVault = () => useBackupMutation(putVaultApi);
export const useDeleteVault = () => useBackupMutation(deleteVaultApi);
export const useLockVault = () => useBackupMutation(lockVaultApi);
export const useDeletePoint = () => useBackupMutation(deletePointApi);
export const usePutPlan = () => useBackupMutation(putPlanApi);
export const useDeletePlan = () => useBackupMutation(deletePlanApi);
export const usePutSelection = () => useBackupMutation(putSelectionApi);
export const useDeleteSelection = () => useBackupMutation(deleteSelectionApi);
export const useStartBackup = () => useBackupMutation(startBackupApi);
export const useStartRestore = () => useBackupMutation(startRestoreApi);
export const useStartCopy = () => useBackupMutation(startCopyApi);
