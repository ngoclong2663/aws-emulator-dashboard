import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  cancelRefreshApi,
  completeHookApi,
  deleteGroupApi,
  deleteHookApi,
  deletePolicyApi,
  deleteScheduledApi,
  executePolicyApi,
  fetchGroup,
  fetchGroups,
  putGroupApi,
  putHookApi,
  putPolicyApi,
  putScheduledApi,
  setCapacityApi,
  setHealthApi,
  setProcessesApi,
  standbyApi,
  startRefreshApi,
  terminateApi,
} from "../api/autoscaling-api";
import { autoscalingKeys } from "../query-keys";

/** Instances launch, wait and get replaced within seconds, and alarms are evaluated about every 30 s. */
const POLL_MS = 10_000;

export const useGroups = () => useQuery({ queryKey: autoscalingKeys.groups(), queryFn: fetchGroups, refetchInterval: POLL_MS });
export const useGroup = (name: string) => useQuery({ queryKey: autoscalingKeys.group(name), queryFn: () => fetchGroup(name), enabled: Boolean(name), refetchInterval: POLL_MS });

/** Every write changes what the group shows: refresh the list and the group. */
function useGroupMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: autoscalingKeys.all }) });
}

export const usePutGroup = () => useGroupMutation(putGroupApi);
export const useDeleteGroup = () => useGroupMutation(({ name, force }: { name: string; force: boolean }) => deleteGroupApi(name, force));
export const useSetCapacity = () => useGroupMutation(setCapacityApi);
export const useSetProcesses = () => useGroupMutation(setProcessesApi);
export const useStartRefresh = () => useGroupMutation(startRefreshApi);
export const useCancelRefresh = () => useGroupMutation(cancelRefreshApi);
export const useSetHealth = () => useGroupMutation(setHealthApi);
export const useTerminate = () => useGroupMutation(terminateApi);
export const useStandby = () => useGroupMutation(standbyApi);
export const usePutPolicy = () => useGroupMutation(putPolicyApi);
export const useDeletePolicy = () => useGroupMutation(({ group, name }: { group: string; name: string }) => deletePolicyApi(group, name));
export const useExecutePolicy = () => useGroupMutation(executePolicyApi);
export const usePutScheduled = () => useGroupMutation(putScheduledApi);
export const useDeleteScheduled = () => useGroupMutation(({ group, name }: { group: string; name: string }) => deleteScheduledApi(group, name));
export const usePutHook = () => useGroupMutation(putHookApi);
export const useDeleteHook = () => useGroupMutation(({ group, name }: { group: string; name: string }) => deleteHookApi(group, name));
export const useCompleteHook = () => useGroupMutation(completeHookApi);
