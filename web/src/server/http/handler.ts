import "server-only";

import { connection } from "next/server";

import { errorResponse } from "./api-error";

type TRouteContext<TParams> = { params: Promise<TParams> };

/**
 * Wraps a Route Handler so every thrown error becomes the standard error JSON.
 * Handlers stay thin: parse input, call one server function, return JSON.
 */
export function route<TParams = Record<string, never>>(
  handler: (request: Request, params: TParams) => Promise<Response>,
) {
  return async (request: Request, context: TRouteContext<TParams>): Promise<Response> => {
    // Always per request. Outside the try: prerendering stops here by throwing, and that must not be caught.
    await connection();
    try {
      return await handler(request, await context.params);
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}
