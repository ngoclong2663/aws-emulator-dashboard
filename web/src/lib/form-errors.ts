import { ApiClientError } from "./api-client";

/** The first field named in a VALIDATION_FAILED error, if any. */
export const errorField = (err: unknown): string | null =>
  err instanceof ApiClientError ? (Object.keys((err.details?.fields as Record<string, unknown>) ?? {})[0] ?? null) : null;

export const errorMessage = (err: unknown, fallback: string): string => (err instanceof ApiClientError ? err.message : fallback);
