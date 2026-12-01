import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { secretKeys } from "@/features/secrets/query-keys";
import { vpcKeys } from "@/features/vpc/query-keys";

import { fetchCluster, fetchDatabases, fetchInstance, fetchLog, fetchOptions, fetchParameterGroups, fetchParameters, fetchSnapshots, fetchSubnetGroups } from "../api/rds-api";
import { isSettled } from "../lib/status";
import { rdsKeys } from "../query-keys";

const POLL_MS = 2_000;

export const useDatabases = () =>
  useQuery({
    queryKey: rdsKeys.databases(),
    queryFn: fetchDatabases,
    refetchInterval: ({ state: { data } }) => (data && [...data.instances, ...data.clusters].some((d) => !isSettled(d.status)) ? POLL_MS : false),
  });
export const useInstance = (id: string, enabled = true) =>
  useQuery({ queryKey: rdsKeys.instance(id), queryFn: () => fetchInstance(id), enabled, refetchInterval: ({ state: { data } }) => (data && !isSettled(data.status) ? POLL_MS : false) });
export const useCluster = (id: string) =>
  useQuery({ queryKey: rdsKeys.cluster(id), queryFn: () => fetchCluster(id), refetchInterval: ({ state: { data } }) => (data && !isSettled(data.status) ? POLL_MS : false) });
export const useLog = (id: string, file: string) => useQuery({ queryKey: rdsKeys.log(id, file), queryFn: () => fetchLog(id, file) });
export const useSnapshots = () =>
  useQuery({
    queryKey: rdsKeys.snapshots(),
    queryFn: fetchSnapshots,
    refetchInterval: ({ state: { data } }) => (data?.snapshots.some((s) => !isSettled(s.status)) ? POLL_MS : false),
  });
export const useSubnetGroups = () => useQuery({ queryKey: rdsKeys.subnetGroups(), queryFn: fetchSubnetGroups });
export const useParameterGroups = () => useQuery({ queryKey: rdsKeys.parameterGroups(), queryFn: fetchParameterGroups });
export const useParameters = (name: string) => useQuery({ queryKey: rdsKeys.parameters(name), queryFn: () => fetchParameters(name) });

/** What can be ordered never changes while the emulator runs. An empty version: the default one. */
export const useOptions = (engine: string, version: string) =>
  useQuery({ queryKey: rdsKeys.options(engine, version), queryFn: () => fetchOptions(engine, version), staleTime: Infinity });

const isOption = (key: readonly unknown[]) => key[1] === "options";

/** Databases also show on the VPC map, and their passwords in Secrets Manager. `gone`: a page that would only flash "doesn't exist". */
export function useRdsMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>, gone?: readonly unknown[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: rdsKeys.all, predicate: (q) => !isOption(q.queryKey) && JSON.stringify(q.queryKey.slice(0, gone?.length)) !== JSON.stringify(gone) }),
        queryClient.invalidateQueries({ queryKey: vpcKeys.all }),
        queryClient.invalidateQueries({ queryKey: secretKeys.all }),
      ]),
  });
}
