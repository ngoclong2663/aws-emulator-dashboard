import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { cloudtrailKeys } from "@/features/cloudtrail/query-keys";

import { deleteRuleApi, evaluateApi, fetchResource, fetchResources, fetchRule, fetchRules, fetchStatus, putRuleApi, recordingApi, setupApi } from "../api/config-api";
import { configKeys } from "../query-keys";

export const useConfigStatus = () => useQuery({ queryKey: configKeys.status(), queryFn: fetchStatus });
export const useRules = () => useQuery({ queryKey: configKeys.rules(), queryFn: fetchRules });
export const useRule = (name: string) => useQuery({ queryKey: configKeys.rule(name), queryFn: () => fetchRule(name), enabled: Boolean(name) });
export const useConfigResources = (type: string) => useQuery({ queryKey: configKeys.resources(type), queryFn: () => fetchResources(type) });
export const useConfigResource = (type: string, id: string) => useQuery({ queryKey: configKeys.resource(type, id), queryFn: () => fetchResource(type, id), enabled: Boolean(type && id) });

/** Every write can change what a Config page shows; the event history gets the call too. */
function useConfigMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: configKeys.all }), client.invalidateQueries({ queryKey: cloudtrailKeys.all })]),
  });
}

export const useSetup = () => useConfigMutation(setupApi);
export const useRecording = () => useConfigMutation(recordingApi);
export const usePutRule = () => useConfigMutation(putRuleApi);
export const useDeleteRule = () => useConfigMutation(deleteRuleApi);
export const useEvaluate = () => useConfigMutation(evaluateApi);
