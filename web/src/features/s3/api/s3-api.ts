import { apiClient, apiUrl } from "@/lib/api-client";

import type {
  TDeleteObjectsResult,
  TListBucketsResponse,
  TListObjectsResponse,
  TObjectDetails,
  TObjectPreview,
  TUploadResult,
} from "../types";

const bucketPath = (bucket: string) => `/s3/buckets/${encodeURIComponent(bucket)}`;

export function fetchBuckets(): Promise<TListBucketsResponse> {
  return apiClient.get("/s3/buckets");
}

export function createBucketApi(name: string): Promise<{ name: string }> {
  return apiClient.post("/s3/buckets", { name });
}

export function deleteBucketApi(bucket: string, force: boolean): Promise<void> {
  return apiClient.delete(bucketPath(bucket), { query: { force: force ? "true" : undefined } });
}

export function fetchObjects(params: {
  bucket: string;
  prefix: string;
  search: string;
  token?: string;
  limit?: number;
}): Promise<TListObjectsResponse> {
  return apiClient.get(`${bucketPath(params.bucket)}/objects`, {
    prefix: params.prefix,
    search: params.search,
    token: params.token,
    limit: params.limit ?? 200,
  });
}

export function uploadObjectsApi(
  bucket: string,
  prefix: string,
  files: File[],
  onProgress?: (loaded: number, total: number) => void,
): Promise<TUploadResult> {
  const form = new FormData();
  form.set("prefix", prefix);
  for (const file of files) form.append("file", file, file.name);
  return apiClient.upload(`${bucketPath(bucket)}/objects`, form, onProgress);
}

export function deleteObjectsApi(bucket: string, keys: string[], prefixes: string[]): Promise<TDeleteObjectsResult> {
  return apiClient.delete(`${bucketPath(bucket)}/objects`, { body: { keys, prefixes } });
}

export function createFolderApi(bucket: string, key: string): Promise<{ key: string }> {
  return apiClient.post(`${bucketPath(bucket)}/folders`, { key });
}

export function fetchObjectDetails(bucket: string, key: string): Promise<TObjectDetails> {
  return apiClient.get(`${bucketPath(bucket)}/object/details`, { key });
}

export function fetchObjectPreview(bucket: string, key: string): Promise<TObjectPreview> {
  return apiClient.get(`${bucketPath(bucket)}/object/preview`, { key });
}

export function objectDownloadUrl(bucket: string, key: string, inline = false): string {
  return apiUrl(`${bucketPath(bucket)}/object`, { key, inline: inline ? 1 : undefined });
}

export function emptyBucketApi(bucket: string): Promise<{ deleted: number }> {
  return apiClient.post(`${bucketPath(bucket)}/empty`);
}
