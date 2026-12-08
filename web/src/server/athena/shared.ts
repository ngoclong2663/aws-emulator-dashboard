import "server-only";

import { codeOf, messageOf } from "@/server/cloudtrail/shared";
import { ApiError } from "@/server/http/api-error";

export { check, codeOf, iso, messageOf, utc } from "@/server/cloudtrail/shared";

/**
 * Athena's errors, as the console's. `starting` marks StartQueryExecution, whose
 * other refusals are the statement's (the emulator refuses syntax errors there).
 */
export async function athena<T>(work: () => Promise<T>, starting = false): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "Athena refused the request";
    if (code === "InvalidRequestException") {
      if (/No output location provided/i.test(message)) throw new ApiError(400, "NO_OUTPUT_LOCATION", "The workgroup has no output location for query results: pick an S3 folder for them, or set one on the workgroup", {});
      if (/WorkGroup is not found/i.test(message)) throw new ApiError(404, "WORKGROUP_NOT_FOUND", "The workgroup does not exist");
      if (/WorkGroup is already created/i.test(message)) throw new ApiError(409, "WORKGROUP_EXISTS", "A workgroup with this name already exists");
      if (/QueryExecution .* was not found/i.test(message)) throw new ApiError(404, "QUERY_NOT_FOUND", "The query does not exist");
      if (/NamedQuery: .* does not exist/i.test(message)) throw new ApiError(404, "SAVED_QUERY_NOT_FOUND", "The saved query does not exist");
      if (starting) throw new ApiError(400, "SQL_REFUSED", message);
    }
    if (code === "ResourceNotFoundException") throw new ApiError(404, "SAVED_QUERY_NOT_FOUND", "The saved query does not exist");
    if (/Exception$/.test(code)) throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}
