import "server-only";

import { codeOf, messageOf } from "@/server/cloudtrail/shared";
import { ApiError } from "@/server/http/api-error";

export { check, codeOf, iso, messageOf } from "@/server/cloudtrail/shared";

/** Glue's errors, as the console's. */
export async function glue<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "Glue refused the request";
    if (code === "EntityNotFoundException") {
      if (/^Database /.test(message)) throw new ApiError(404, "DATABASE_NOT_FOUND", "The database does not exist");
      throw new ApiError(404, "TABLE_NOT_FOUND", "The table does not exist");
    }
    if (code === "AlreadyExistsException") throw new ApiError(409, "DATABASE_EXISTS", "A database with this name already exists");
    if (/Exception$/.test(code)) throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}
