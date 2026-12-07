import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { fetchDistribution, fetchDistributions, invalidateApi, testFunctionApi, updateDistributionApi } from "../api/cloudfront-api";
import { cloudfrontKeys } from "../query-keys";

export const useDistributions = () => useQuery({ queryKey: cloudfrontKeys.distributions(), queryFn: fetchDistributions });

/** Looked at again while a change or an invalidation is in progress: both finish within seconds in the emulator. */
export const useDistribution = (id: string) =>
  useQuery({
    queryKey: cloudfrontKeys.distribution(id),
    queryFn: () => fetchDistribution(id),
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data && (q.state.data.status !== "Deployed" || q.state.data.invalidations.some((i) => i.status !== "Completed")) ? 2_000 : false),
  });

export function useUpdateDistribution(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: updateDistributionApi, onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: cloudfrontKeys.distribution(id) }), client.invalidateQueries({ queryKey: cloudfrontKeys.distributions() })]) });
}

export function useInvalidate(id: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: invalidateApi, onSuccess: () => client.invalidateQueries({ queryKey: cloudfrontKeys.distribution(id) }) });
}

export const useTestFunction = () => useMutation({ mutationFn: testFunctionApi });
