import { useQuery } from "@tanstack/react-query";

import { fetchCluster, fetchDatabases, fetchInstance, fetchLog, fetchParameterGroups, fetchParameters, fetchSnapshots, fetchSubnetGroups } from "../api/rds-api";
import { isSettled } from "../lib/status";
import { rdsKeys } from "../query-keys";

const POLL_MS = 2_000;

export const useDatabases = () =>
  useQuery({
    queryKey: rdsKeys.databases(),
    queryFn: fetchDatabases,
    refetchInterval: ({ state: { data } }) => (data && [...data.instances, ...data.clusters].some((d) => !isSettled(d.status)) ? POLL_MS : false),
  });
export const useInstance = (id: string) =>
  useQuery({ queryKey: rdsKeys.instance(id), queryFn: () => fetchInstance(id), refetchInterval: ({ state: { data } }) => (data && !isSettled(data.status) ? POLL_MS : false) });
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
