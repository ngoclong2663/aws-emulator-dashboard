import { apiClient } from "@/lib/api-client";

import type { TCreateSecretBody, TDeleteSecretBody, TUpdateSecretBody } from "../schemas/secrets-schemas";
import type { TSecretDetails, TSecretSummary, TSecretValue, TSecretVersion } from "../types";

const one = (id: string, suffix = "") => `/secrets/secret${suffix}?id=${encodeURIComponent(id)}`;

export const fetchSecrets = (includeDeleted: boolean) =>
  apiClient.get<{ secrets: TSecretSummary[] }>("/secrets", { includeDeleted: includeDeleted ? "true" : undefined });
export const createSecretApi = (body: TCreateSecretBody) => apiClient.post<{ name: string; arn: string }>("/secrets", body);
export const fetchSecret = (id: string) => apiClient.get<TSecretDetails>(one(id));
export const updateSecretApi = (id: string, body: TUpdateSecretBody) => apiClient.request<void>(one(id), "PATCH", body);
export const deleteSecretApi = (id: string, body: TDeleteSecretBody) => apiClient.delete<{ deletionDate: string | null }>(one(id), { body });
export const restoreSecretApi = (id: string) => apiClient.post<void>(one(id, "/restore"));
export const fetchSecretValue = (id: string, stage: string) => apiClient.get<TSecretValue>("/secrets/secret/value", { id, stage });
export const putSecretValueApi = (id: string, value: string) => apiClient.put<{ versionId: string; stages: string[] }>(one(id, "/value"), { value });
export const fetchSecretVersions = (id: string) => apiClient.get<{ versions: TSecretVersion[] }>(one(id, "/versions"));
export const fetchRandomPassword = () => apiClient.get<{ password: string }>("/secrets/random-password", { length: 32, excludePunctuation: "true" });
