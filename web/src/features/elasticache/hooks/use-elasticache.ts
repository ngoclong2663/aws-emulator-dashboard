import { useQuery } from "@tanstack/react-query";

import { fetchCache, fetchCaches, fetchParameterGroups, fetchParameters, fetchSnapshots, fetchSubnetGroups, fetchUsers } from "../api/elasticache-api";
import { isSettled } from "../lib/status";
import { cacheKeys } from "../query-keys";
import type { TCacheKind } from "../types";

/** A cache settles within seconds in the emulator (measured), so pages poll only meanwhile. */
const POLL_MS = 2_000;
const pollUnless = (statuses: string[] | undefined) => (statuses?.some((s) => !isSettled(s)) ? POLL_MS : false);

export const useCaches = () =>
  useQuery({ queryKey: cacheKeys.caches(), queryFn: fetchCaches, refetchInterval: ({ state: { data } }) => pollUnless(data?.caches.map((c) => c.status)) });
export const useCache = (kind: TCacheKind, id: string) =>
  useQuery({ queryKey: cacheKeys.cache(kind, id), queryFn: () => fetchCache(kind, id), refetchInterval: ({ state: { data } }) => pollUnless(data && [data.status]) });
export const useSnapshots = () =>
  useQuery({ queryKey: cacheKeys.snapshots(), queryFn: fetchSnapshots, refetchInterval: ({ state: { data } }) => pollUnless(data?.snapshots.map((s) => s.status)) });
export const useSubnetGroups = () => useQuery({ queryKey: cacheKeys.subnetGroups(), queryFn: fetchSubnetGroups });
export const useParameterGroups = () => useQuery({ queryKey: cacheKeys.parameterGroups(), queryFn: fetchParameterGroups });
export const useParameters = (name: string) => useQuery({ queryKey: cacheKeys.parameters(name), queryFn: () => fetchParameters(name) });
export const useUsers = () => useQuery({ queryKey: cacheKeys.users(), queryFn: fetchUsers });
