import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { vpcKeys } from "@/features/vpc/query-keys";

import { fetchLoadBalancer, fetchLoadBalancers, fetchTargetGroup, fetchTargetGroups } from "../api/elb-api";
import { elbKeys } from "../query-keys";

/** A new load balancer is active within 2 s, and a new target settles within seconds (measured). */
const POLL_MS = 2_000;
const isSettling = (state: string) => state === "provisioning" || state === "initial" || state === "draining";

export const useLoadBalancers = () =>
  useQuery({
    queryKey: elbKeys.loadBalancers(),
    queryFn: fetchLoadBalancers,
    refetchInterval: (query) => (query.state.data?.loadBalancers.some((l) => isSettling(l.state)) ? POLL_MS : false),
  });

export const useLoadBalancer = (arn: string) =>
  useQuery({
    queryKey: elbKeys.loadBalancer(arn),
    queryFn: () => fetchLoadBalancer(arn),
    refetchInterval: (query) => (query.state.data && isSettling(query.state.data.state) ? POLL_MS : false),
  });

export const useTargetGroups = (filter: { vpc?: string; instance?: string } = {}) =>
  useQuery({ queryKey: elbKeys.targetGroups(filter), queryFn: () => fetchTargetGroups(filter) });

export const useTargetGroup = (arn: string) =>
  useQuery({
    queryKey: elbKeys.targetGroup(arn),
    queryFn: () => fetchTargetGroup(arn),
    refetchInterval: (query) => (query.state.data?.targets.some((t) => isSettling(t.state)) ? POLL_MS : false),
  });

/** Load balancers also show on the VPC map, so both are refreshed. */
export function useElbMutation<TInput, TResult>(mutationFn: (input: TInput) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: elbKeys.all }), queryClient.invalidateQueries({ queryKey: vpcKeys.all })]),
  });
}

/** After a delete, the page still shows the deleted thing: refetching it would only flash "doesn't exist". */
export function useElbDelete(deleteFn: (arn: string) => Promise<void>, ownKey: (arn: string) => readonly unknown[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: deleteFn,
    onSuccess: (_result, arn) => {
      const own = JSON.stringify(ownKey(arn));
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: elbKeys.all, predicate: (q) => JSON.stringify(q.queryKey) !== own }),
        queryClient.invalidateQueries({ queryKey: vpcKeys.all }),
      ]);
    },
  });
}
