import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { changeRecordsApi, createHealthCheckApi, deleteHealthCheckApi, fetchHealthCheck, fetchHealthChecks, fetchZone, fetchZones } from "../api/route53-api";
import { route53Keys } from "../query-keys";

export const useZones = () => useQuery({ queryKey: route53Keys.zones(), queryFn: fetchZones });
export const useZone = (id: string) => useQuery({ queryKey: route53Keys.zone(id), queryFn: () => fetchZone(id), enabled: Boolean(id) });

/** Checkers report every 10 or 30 seconds, so a check's status is looked at again. */
export const useHealthChecks = (pollMs: number | false = 15_000) => useQuery({ queryKey: route53Keys.healthChecks(), queryFn: fetchHealthChecks, refetchInterval: pollMs });
export const useHealthCheck = (id: string) => useQuery({ queryKey: route53Keys.healthCheck(id), queryFn: () => fetchHealthCheck(id), enabled: Boolean(id), refetchInterval: 15_000 });

export function useChangeRecords(zoneId: string) {
  const client = useQueryClient();
  return useMutation({ mutationFn: changeRecordsApi, onSuccess: () => Promise.all([client.invalidateQueries({ queryKey: route53Keys.zone(zoneId) }), client.invalidateQueries({ queryKey: route53Keys.zones() })]) });
}

export function useCreateHealthCheck() {
  const client = useQueryClient();
  return useMutation({ mutationFn: createHealthCheckApi, onSuccess: () => client.invalidateQueries({ queryKey: route53Keys.healthChecks() }) });
}

export function useDeleteHealthCheck() {
  const client = useQueryClient();
  return useMutation({ mutationFn: deleteHealthCheckApi, onSuccess: () => client.invalidateQueries({ queryKey: route53Keys.healthChecks() }) });
}
