import { apiClient } from "@/lib/api-client";

import type { TCreateParameterBody, TLabelVersionBody, TUpdateParameterBody } from "../schemas/ssm-schemas";
import type { TExport, TExportFormat, TParameterDetails, TParameterSummary, TParameterValue, TParameterVersion } from "../types";

const one = (name: string, suffix = "") => `/ssm/parameter${suffix}?name=${encodeURIComponent(name)}`;

export const fetchParameters = () => apiClient.get<{ parameters: TParameterSummary[] }>("/ssm/parameters");
export const createParameterApi = (body: TCreateParameterBody) => apiClient.post<{ name: string; version: number }>("/ssm/parameters", body);
export const deleteParametersApi = (names: string[]) =>
  apiClient.delete<{ deleted: number; notFound: string[] }>("/ssm/parameters", { body: { names } });

export const fetchParameter = (name: string) => apiClient.get<TParameterDetails>(one(name));
export const updateParameterApi = (name: string, body: TUpdateParameterBody) => apiClient.put<{ name: string; version: number }>(one(name), body);
export const deleteParameterApi = (name: string) => apiClient.delete<void>(one(name));
export const fetchValue = (name: string, options: { decrypt?: boolean; selector?: string } = {}) =>
  apiClient.get<TParameterValue>("/ssm/parameter/value", { name, decrypt: options.decrypt ? "true" : undefined, selector: options.selector });
export const fetchHistory = (name: string) => apiClient.get<{ versions: TParameterVersion[] }>(one(name, "/history"));
export const labelVersionApi = (name: string, body: TLabelVersionBody) => apiClient.post<{ invalidLabels: string[] }>(one(name, "/labels"), body);
export const fetchExport = (path: string, format: TExportFormat) => apiClient.get<TExport>("/ssm/export", { path, format });
