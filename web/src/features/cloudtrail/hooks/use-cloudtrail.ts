import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { configKeys } from "@/features/config/query-keys";

import { bucketPolicyApi, deleteTrailApi, fetchEvent, fetchEvents, fetchTrail, fetchTrails, loggingApi, putTrailApi, selectorsApi } from "../api/cloudtrail-api";
import { cloudtrailKeys } from "../query-keys";
import type { TEventsQuery } from "../schemas/cloudtrail-schemas";

export const useEvents = (q: TEventsQuery) => useQuery({ queryKey: cloudtrailKeys.events(q), queryFn: () => fetchEvents(q), placeholderData: keepPreviousData });
export const useEvent = (id: string) => useQuery({ queryKey: cloudtrailKeys.event(id), queryFn: () => fetchEvent(id), enabled: Boolean(id) });
export const useTrails = () => useQuery({ queryKey: cloudtrailKeys.trails(), queryFn: fetchTrails });
export const useTrail = (name: string) => useQuery({ queryKey: cloudtrailKeys.trail(name), queryFn: () => fetchTrail(name), enabled: Boolean(name) });

/** Every write can change what a CloudTrail page shows (and a bucket policy, Config's status): refresh them. */
function useTrailMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: cloudtrailKeys.all }), client.invalidateQueries({ queryKey: configKeys.all })]),
  });
}

export const usePutTrail = () => useTrailMutation(putTrailApi);
export const useDeleteTrail = () => useTrailMutation(deleteTrailApi);
export const useLogging = () => useTrailMutation(loggingApi);
export const useSelectors = () => useTrailMutation(selectorsApi);
export const useBucketPolicy = () => useTrailMutation(bucketPolicyApi);
