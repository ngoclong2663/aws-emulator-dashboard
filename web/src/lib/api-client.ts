import type { TApiErrorBody } from "@/types/api";

/** Where the browser sends API calls. Point it at the Rust backend later (pdm/epic4). */
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export function apiUrl(path: string, query?: Record<string, string | number | undefined | null>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
  }
  const qs = params.toString();
  return `${API_BASE_URL}${path}${qs ? `?${qs}` : ""}`;
}

async function toError(response: Response): Promise<ApiClientError> {
  try {
    const body = (await response.json()) as Partial<TApiErrorBody>;
    if (body.error) {
      return new ApiClientError(response.status, body.error.code, body.error.message, body.error.details);
    }
  } catch {
    // Not JSON: fall through.
  }
  return new ApiClientError(response.status, "HTTP_ERROR", `Request failed with status ${response.status}`);
}

async function request<TResult>(path: string, init?: RequestInit & { query?: Record<string, string | number | undefined | null> }): Promise<TResult> {
  const { query, headers, ...rest } = init ?? {};
  const response = await fetch(apiUrl(path, query), {
    ...rest,
    credentials: "same-origin",
    headers: { Accept: "application/json", ...(rest.body && typeof rest.body === "string" ? { "Content-Type": "application/json" } : {}), ...headers },
  });
  if (!response.ok) throw await toError(response);
  if (response.status === 204) return undefined as TResult;
  return (await response.json()) as TResult;
}

/** multipart upload with progress (fetch cannot report upload progress). POST unless told otherwise. */
function upload<TResult>(
  path: string,
  form: FormData,
  onProgress?: (loaded: number, total: number) => void,
  options?: { method?: "POST" | "PUT"; query?: Record<string, string> },
): Promise<TResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options?.method ?? "POST", apiUrl(path, options?.query));
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded, event.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(xhr.response as TResult);
        return;
      }
      const body = xhr.response as Partial<TApiErrorBody> | null;
      reject(
        body?.error
          ? new ApiClientError(xhr.status, body.error.code, body.error.message, body.error.details)
          : new ApiClientError(xhr.status, "HTTP_ERROR", `Upload failed with status ${xhr.status}`),
      );
    };
    xhr.onerror = () => reject(new ApiClientError(0, "NETWORK_ERROR", "The console server did not answer"));
    xhr.send(form);
  });
}

export const apiClient = {
  get: <TResult>(path: string, query?: Record<string, string | number | undefined | null>) =>
    request<TResult>(path, { method: "GET", query }),
  post: <TResult>(path: string, body?: unknown) =>
    request<TResult>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <TResult>(path: string, body?: unknown) =>
    request<TResult>(path, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) }),
  delete: <TResult>(path: string, options?: { body?: unknown; query?: Record<string, string | number | undefined | null> }) =>
    request<TResult>(path, {
      method: "DELETE",
      query: options?.query,
      body: options?.body === undefined ? undefined : JSON.stringify(options.body),
    }),
  /** Any method with an optional JSON body, e.g. PATCH. */
  request: <TResult>(path: string, method: string, body?: unknown) =>
    request<TResult>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
  upload,
};
