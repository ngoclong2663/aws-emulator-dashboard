import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { isSettled as isCacheSettled } from "@/features/elasticache/lib/status";
import { isSettled } from "@/features/rds/lib/status";

import { fetchTopology, fetchVpcs, fetchZones } from "../api/vpc-api";
import { vpcKeys } from "../query-keys";
import type { TTopology } from "../types";

/** NAT gateways, load balancers, databases and caches take a few seconds to appear or go, so the page polls until they settle. */
const isSettling = (t: TTopology | undefined) =>
  t !== undefined && (t.natGateways.some((n) => n.state === "pending" || n.state === "deleting") || t.loadBalancers.some((l) => l.state === "provisioning") || t.databases.some((d) => !isSettled(d.status)) || t.caches.some((c) => !isCacheSettled(c.status)));

export const useVpcs = () => useQuery({ queryKey: vpcKeys.list(), queryFn: fetchVpcs });
export const useZones = () => useQuery({ queryKey: vpcKeys.zones(), queryFn: fetchZones, staleTime: Infinity });
export const useTopology = (id: string, enabled = true) =>
  useQuery({
    enabled,
    queryKey: vpcKeys.topology(id),
    queryFn: () => fetchTopology(id),
    refetchInterval: (query) => (isSettling(query.state.data) ? 2_000 : false),
  });

/** Any change to a VPC can change its topology (and so every tab), so everything is refreshed. */
export function useVpcMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: vpcKeys.all }) });
}
