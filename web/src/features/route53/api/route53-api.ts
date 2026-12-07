import { apiClient } from "@/lib/api-client";

import type { TChangeBody, THealthCheckCreate, TTestBody } from "../schemas/route53-schemas";
import type { THealthCheck, THealthCheckDetails, TTestResult, TZone, TZoneDetails } from "../types";

export const fetchZones = () => apiClient.get<{ zones: TZone[] }>("/route53/zones");
export const fetchZone = (id: string) => apiClient.get<TZoneDetails>("/route53/zones/detail", { id });
export const testRecordApi = (body: TTestBody) => apiClient.post<TTestResult>("/route53/test", body);
export const changeRecordsApi = (body: TChangeBody) => apiClient.put<{ status: string }>("/route53/records", body);
export const fetchHealthChecks = () => apiClient.get<{ healthChecks: THealthCheck[] }>("/route53/health-checks");
export const fetchHealthCheck = (id: string) => apiClient.get<THealthCheckDetails>("/route53/health-checks/detail", { id });
export const createHealthCheckApi = (body: THealthCheckCreate) => apiClient.post<{ id: string }>("/route53/health-checks", body);
export const deleteHealthCheckApi = (id: string) => apiClient.delete<void>("/route53/health-checks", { query: { id } });
