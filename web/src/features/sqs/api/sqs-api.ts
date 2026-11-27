import { apiClient } from "@/lib/api-client";

import type { TCreateQueueBody, TReceiveBody, TSendMessageBody } from "../schemas/sqs-schemas";
import type { TQueueDetails, TQueueSummary, TReceiveResponse, TRedriveStatus, TSendResponse } from "../types";

const queuePath = (name: string) => `/sqs/queues/${encodeURIComponent(name)}`;

export const fetchQueues = () => apiClient.get<{ queues: TQueueSummary[] }>("/sqs/queues");
export const fetchQueue = (name: string) => apiClient.get<TQueueDetails>(queuePath(name));
export const createQueueApi = (body: TCreateQueueBody) => apiClient.post<{ name: string; url: string }>("/sqs/queues", body);
export const deleteQueueApi = (name: string) => apiClient.delete<void>(queuePath(name));
export const purgeQueueApi = (name: string) => apiClient.post<void>(`${queuePath(name)}/purge`);
export const sendMessageApi = (name: string, body: TSendMessageBody) => apiClient.post<TSendResponse>(`${queuePath(name)}/messages`, body);
export const receiveMessagesApi = (name: string, body: Partial<TReceiveBody>) =>
  apiClient.post<TReceiveResponse>(`${queuePath(name)}/messages/receive`, body);
export const deleteMessagesApi = (name: string, receiptHandles: string[]) =>
  apiClient.delete<{ deleted: number; failed: number }>(`${queuePath(name)}/messages`, { body: { receiptHandles } });
export const startRedriveApi = (name: string) => apiClient.post<{ taskHandle: string }>(`${queuePath(name)}/redrive`);
export const fetchRedriveStatus = (name: string) => apiClient.get<TRedriveStatus>(`${queuePath(name)}/redrive`);
