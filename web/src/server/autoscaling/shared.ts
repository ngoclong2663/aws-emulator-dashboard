import "server-only";

import { ApiError } from "@/server/http/api-error";

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();

export const iso = (d: Date | undefined | null) => (d ? d.toISOString() : null);

/** Auto Scaling answers most refusals with ValidationError: the message says which. */
export async function autoscaling<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err);
    if (code === "ValidationError") {
      if (/AutoScalingGroup name not found|^Group .+ not found/i.test(message)) throw new ApiError(404, "GROUP_NOT_FOUND", "The Auto Scaling group does not exist");
      if (/^Policy .+ not found/i.test(message)) throw new ApiError(404, "POLICY_NOT_FOUND", "The scaling policy does not exist");
      if (/No Lifecycle Hook found/i.test(message)) throw new ApiError(404, "HOOK_NOT_FOUND", "The lifecycle hook does not exist");
      if (/Scheduled action name not found/i.test(message)) throw new ApiError(404, "SCHEDULED_ACTION_NOT_FOUND", "The scheduled action does not exist");
      throw new ApiError(400, "AWS_VALIDATION_ERROR", message || "Auto Scaling refused the request");
    }
    if (code === "AlreadyExists" || code === "AlreadyExistsFault") throw new ApiError(409, "GROUP_EXISTS", "An Auto Scaling group with this name already exists");
    if (code === "ScalingActivityInProgress" || code === "ScalingActivityInProgressFault" || code === "ResourceInUse" || code === "ResourceInUseFault" || code === "InstanceRefreshInProgress" || code === "InstanceRefreshInProgressFault")
      throw new ApiError(409, "SCALING_IN_PROGRESS", message || "A scaling activity is in progress");
    if (code === "ActiveInstanceRefreshNotFound" || code === "ActiveInstanceRefreshNotFoundFault") throw new ApiError(400, "AWS_VALIDATION_ERROR", message || "No instance refresh is in progress");
    if (code === "LimitExceeded" || code === "LimitExceededFault") throw new ApiError(400, "AWS_VALIDATION_ERROR", message || "An Auto Scaling limit was reached");
    throw err;
  }
}
