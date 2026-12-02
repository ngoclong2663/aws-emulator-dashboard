import { apiClient } from "@/lib/api-client";

import type { TEventBody } from "../schemas/events-schemas";
import type { TArchive, TBus, TInput, TMatch, TRule, TRuleDetails, TSchedule, TScheduleDetails } from "../types";

export const fetchBuses = () => apiClient.get<{ buses: TBus[] }>("/events/buses");
export const fetchRules = () => apiClient.get<{ rules: TRule[] }>("/events/rules");
export const fetchRule = (bus: string, name: string) => apiClient.get<TRuleDetails>("/events/rules/detail", { bus, name });
export const fetchRuleInput = (bus: string, name: string, target: string) => apiClient.get<TInput>("/events/rules/input", { bus, name, target });
export const fetchArchives = () => apiClient.get<{ archives: TArchive[] }>("/events/archives");
export const matchEventApi = (body: TEventBody) => apiClient.post<{ rules: TMatch[] }>("/events/match", body);
export const sendEventApi = (body: TEventBody) => apiClient.post<{ eventId: string }>("/events/send", body);
export const fetchSchedules = () => apiClient.get<{ schedules: TSchedule[] }>("/scheduler/schedules");
export const fetchSchedule = (group: string, name: string) => apiClient.get<TScheduleDetails>("/scheduler/schedules/detail", { group, name });
export const fetchScheduleInput = (group: string, name: string) => apiClient.get<TInput>("/scheduler/schedules/input", { group, name });
