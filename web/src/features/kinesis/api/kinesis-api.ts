import { apiClient } from "@/lib/api-client";

import type { TPutBody, TReadBody, TStreamUpdate } from "../schemas/kinesis-schemas";
import type { TPutResult, TReadResult, TStream, TStreamDetails } from "../types";

export const fetchStreams = () => apiClient.get<{ streams: TStream[] }>("/kinesis/streams");
export const fetchStream = (name: string) => apiClient.get<TStreamDetails>("/kinesis/streams/detail", { name });
export const putRecordApi = (body: TPutBody) => apiClient.post<TPutResult>("/kinesis/put", body);
export const readRecordsApi = (body: TReadBody) => apiClient.post<TReadResult>("/kinesis/read", body);
export const updateStreamApi = (body: TStreamUpdate) => apiClient.put<{ name: string }>("/kinesis/streams", body);
