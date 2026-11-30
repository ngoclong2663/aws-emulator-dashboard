import "server-only";

import { ApiError } from "@/server/http/api-error";

/**
 * Secrets Manager shares error names with other services (DynamoDB also throws
 * ResourceNotFoundException), so its errors are mapped here and not in api-error.ts.
 */
export async function mapSecretErrors<TResult>(call: Promise<TResult>): Promise<TResult> {
  try {
    return await call;
  } catch (err) {
    const { name, message = "" } = err as { name?: string; message?: string };
    if (name === "ResourceNotFoundException") {
      throw /secret value for/i.test(message)
        ? new ApiError(404, "SECRET_VALUE_NOT_FOUND", "The secret has no value at this stage")
        : new ApiError(404, "SECRET_NOT_FOUND", "The secret does not exist");
    }
    if (name === "ResourceExistsException") throw new ApiError(409, "SECRET_ALREADY_EXISTS", "A secret with this name already exists");
    if (name === "InvalidRequestException" && /(marked|scheduled) for deletion/i.test(message)) {
      throw new ApiError(409, "SECRET_SCHEDULED_FOR_DELETION", "The secret is scheduled for deletion. Restore it first.");
    }
    if (name === "InvalidRequestException" || name === "InvalidParameterException") throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}
