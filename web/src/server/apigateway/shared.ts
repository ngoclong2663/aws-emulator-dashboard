import "server-only";

import { ApiError } from "@/server/http/api-error";

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();

export const iso = (d: Date | undefined | null) => (d ? d.toISOString() : null);

type TMissing = { code: string; message: string };

export const API_MISSING: TMissing = { code: "API_NOT_FOUND", message: "The API does not exist" };
export const ROUTE_MISSING: TMissing = { code: "ROUTE_NOT_FOUND", message: "The route does not exist" };
export const INTEGRATION_MISSING: TMissing = { code: "INTEGRATION_NOT_FOUND", message: "The integration does not exist" };
export const AUTHORIZER_MISSING: TMissing = { code: "AUTHORIZER_NOT_FOUND", message: "The authorizer does not exist" };
export const STAGE_MISSING: TMissing = { code: "STAGE_NOT_FOUND", message: "The stage does not exist" };
export const KEY_MISSING: TMissing = { code: "KEY_NOT_FOUND", message: "The API key does not exist" };
export const PLAN_MISSING: TMissing = { code: "PLAN_NOT_FOUND", message: "The usage plan does not exist" };

/**
 * API Gateway answers NotFoundException for every kind of thing: its message says
 * when it was the API or the stage; otherwise it was what the call named (`missing`).
 */
export async function gateway<T>(work: () => Promise<T>, missing: TMissing = API_MISSING): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err);
    if (code === "NotFoundException") {
      if (/Invalid API identifier/i.test(message)) throw new ApiError(404, API_MISSING.code, API_MISSING.message);
      if (/Invalid stage identifier/i.test(message)) throw new ApiError(404, STAGE_MISSING.code, STAGE_MISSING.message);
      throw new ApiError(404, missing.code, missing.message);
    }
    if (code === "ConflictException") {
      if (/^Route with key .+ already exists/i.test(message)) throw new ApiError(409, "ROUTE_EXISTS", message);
      if (/Cannot delete Integration because it is referenced/i.test(message)) throw new ApiError(409, "INTEGRATION_IN_USE", message);
      if (/stage .*already exist/i.test(message)) throw new ApiError(409, "STAGE_EXISTS", "A stage with this name already exists");
      throw new ApiError(400, "AWS_VALIDATION_ERROR", message || "API Gateway refused the request");
    }
    if (code === "BadRequestException") throw new ApiError(400, "AWS_VALIDATION_ERROR", message || "API Gateway refused the request");
    throw err;
  }
}
