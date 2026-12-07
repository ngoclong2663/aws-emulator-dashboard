import { apiClient } from "@/lib/api-client";

import type { TDataKeyBody, TDecryptBody, TDeletionBody, TEncryptBody, TKeyState, TRotationBody } from "../schemas/kms-schemas";
import type { TDataKey, TDecrypted, TEncrypted, TKey, TKeyDetails, TKeyUsers } from "../types";

export const fetchKeys = () => apiClient.get<{ keys: TKey[] }>("/kms/keys");
export const fetchKey = (id: string) => apiClient.get<TKeyDetails>("/kms/keys/detail", { id });
export const fetchKeyUsers = (id: string) => apiClient.get<TKeyUsers>("/kms/keys/used-by", { id });
export const encryptApi = (body: TEncryptBody) => apiClient.post<TEncrypted>("/kms/encrypt", body);
export const decryptApi = (body: TDecryptBody) => apiClient.post<TDecrypted>("/kms/decrypt", body);
export const dataKeyApi = (body: TDataKeyBody) => apiClient.post<TDataKey>("/kms/data-key", body);
export const setKeyStateApi = (body: TKeyState) => apiClient.post<{ id: string }>("/kms/keys/state", body);
export const setRotationApi = (body: TRotationBody) => apiClient.post<{ id: string }>("/kms/keys/rotation", body);
export const rotateNowApi = (id: string) => apiClient.post<{ id: string }>("/kms/keys/rotate", { id });
export const scheduleDeletionApi = (body: TDeletionBody) => apiClient.post<{ id: string; deletionDate: string | null }>("/kms/keys/deletion", body);
export const cancelDeletionApi = (id: string) => apiClient.delete<{ id: string }>("/kms/keys/deletion", { query: { id } });
