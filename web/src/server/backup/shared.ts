import "server-only";

import { codeOf, messageOf } from "@/server/cloudtrail/shared";
import { ApiError } from "@/server/http/api-error";

export { check, codeOf, iso, messageOf } from "@/server/cloudtrail/shared";

/** AWS Backup's errors, as the console's. */
export async function backup<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "AWS Backup refused the request";
    if (code === "AlreadyExistsException") throw new ApiError(409, "VAULT_EXISTS", "A backup vault with this name already exists");
    // The emulator answers AccessDenied for a vault that doesn't exist.
    if (code === "AccessDeniedException" && /Insufficient privileges/i.test(message)) throw new ApiError(404, "VAULT_NOT_FOUND", "The backup vault does not exist");
    if (/still holds .* recovery point/i.test(message)) throw new ApiError(409, "VAULT_NOT_EMPTY", message);
    if (/configured with Lock/i.test(message)) throw new ApiError(409, "VAULT_LOCKED", "The vault is locked: its recovery points can't be deleted before their retention ends");
    if (/selections must be deleted/i.test(message)) throw new ApiError(409, "PLAN_HAS_SELECTIONS", "Delete the plan's resource assignments first");
    if (/Cannot find (Backup|restore) job|Copy job not found/i.test(message)) throw new ApiError(404, "JOB_NOT_FOUND", "The job does not exist");
    if (/Cannot find recovery point/i.test(message)) throw new ApiError(404, "RECOVERY_POINT_NOT_FOUND", "The recovery point does not exist");
    if (/Invalid Backup plan ID|backup plan does not exist|Failed reading Backup plan|does not name a backup plan|Cannot find Backup plan with ID/i.test(message)) throw new ApiError(404, "PLAN_NOT_FOUND", "The backup plan does not exist");
    if (/Invalid Backup selection ID/i.test(message)) throw new ApiError(404, "SELECTION_NOT_FOUND", "The resource assignment does not exist");
    if (/Backup vault .* not found/i.test(message)) throw new ApiError(404, "VAULT_NOT_FOUND", message);
    if (/Exception$/.test(code)) throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}
