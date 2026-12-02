import { useMutation, useQuery } from "@tanstack/react-query";

import { fetchArchives, fetchBuses, fetchRule, fetchRules, fetchSchedule, fetchSchedules } from "../api/events-api";
import { eventKeys } from "../query-keys";
import type { TInput } from "../types";

/** Failures are counted a moment after a delivery, so a rule's page looks again. */
const POLL_MS = 5_000;

export const useBuses = () => useQuery({ queryKey: eventKeys.buses(), queryFn: fetchBuses });
export const useRules = () => useQuery({ queryKey: eventKeys.rules(), queryFn: fetchRules });
export const useRule = (bus: string, name: string, pollMs: number | false = POLL_MS) =>
  useQuery({ queryKey: eventKeys.rule(bus, name), queryFn: () => fetchRule(bus, name), refetchInterval: pollMs });
export const useArchives = () => useQuery({ queryKey: eventKeys.archives(), queryFn: fetchArchives });
export const useSchedules = () => useQuery({ queryKey: eventKeys.schedules(), queryFn: fetchSchedules });
export const useSchedule = (group: string, name: string) => useQuery({ queryKey: eventKeys.schedule(group, name), queryFn: () => fetchSchedule(group, name) });

/** A mutation, so that an input, which may hold a secret, stays out of the query cache. */
export const useReveal = (read: () => Promise<TInput>) => useMutation({ mutationFn: read, gcTime: 0 });
