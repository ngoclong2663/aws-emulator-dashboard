import "server-only";

import { ApiError } from "@/server/http/api-error";

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();

export const iso = (d: Date | undefined | null) => (d ? d.toISOString() : null);

/** CloudWatch's errors in the console's shape. */
export async function cloudwatch<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    if (code === "ResourceNotFound" || code === "ResourceNotFoundException") throw new ApiError(404, "ALARM_NOT_FOUND", "The alarm does not exist");
    if (code === "InvalidParameterValue" || code === "InvalidParameterValueException" || code === "InvalidParameterCombination" || code === "MissingParameter" || code === "ValidationError" || code === "LimitExceeded")
      throw new ApiError(400, "AWS_VALIDATION_ERROR", messageOf(err) || "CloudWatch refused the request");
    throw err;
  }
}

/** CloudWatch Logs' errors in the console's shape. */
export async function logs<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    if (code === "ResourceNotFoundException") throw new ApiError(404, "LOG_GROUP_NOT_FOUND", "The log group does not exist");
    if (code === "MalformedQueryException" || code === "InvalidParameterException") throw new ApiError(400, "INVALID_PATTERN", messageOf(err) || "CloudWatch Logs refused the pattern");
    if (code === "LimitExceededException") throw new ApiError(400, "AWS_VALIDATION_ERROR", messageOf(err) || "Too many filters");
    throw err;
  }
}
