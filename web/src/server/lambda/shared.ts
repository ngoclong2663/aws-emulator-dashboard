import "server-only";

import { ApiError } from "@/server/http/api-error";

/** Every call here names one function, so a missing resource is that function. */
export async function lambdaCall<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const { name, message = "" } = (err ?? {}) as { name?: string; message?: string };
    if (name === "ResourceNotFoundException") throw new ApiError(404, "FUNCTION_NOT_FOUND", "The function does not exist");
    if (name === "ResourceConflictException" && message.includes("already exist")) throw new ApiError(409, "FUNCTION_ALREADY_EXISTS", "A function with this name already exists");
    if (name === "ResourceConflictException") throw new ApiError(409, "FUNCTION_NOT_READY", "The function is being created or changed. Try again in a few seconds");
    if (name === "InvalidRuntimeException") throw new ApiError(400, "RUNTIME_NOT_SUPPORTED", "The emulator runs only Node.js and Python functions");
    throw err;
  }
}

/** Every page of a Lambda list, which pages with a marker. */
export async function markerPages<TItem>(page: (marker: string | undefined) => Promise<{ items: TItem[] | undefined; next: string | undefined }>): Promise<TItem[]> {
  const all: TItem[] = [];
  let marker: string | undefined;
  do {
    const { items, next } = await page(marker);
    all.push(...(items ?? []));
    marker = next;
  } while (marker);
  return all;
}

export const fieldError = (field: string, message: string) => new ApiError(400, "VALIDATION_FAILED", message, { fields: { [field]: [message] } });
export const formError = (message: string) => new ApiError(400, "VALIDATION_FAILED", message, { fields: {}, form: [message] });
