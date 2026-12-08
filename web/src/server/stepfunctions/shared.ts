import "server-only";

import { ApiError } from "@/server/http/api-error";

const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();

export const iso = (d: Date | undefined | null) => (d ? d.toISOString() : null);

/** "us-east-1" and "000000000000" from any ARN. */
export function arnParts(arn: string): { region: string; account: string } {
  const p = arn.split(":");
  return { region: p[3] ?? "", account: p[4] ?? "" };
}

/** Step Functions' errors, as the console's. */
export async function states<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "Step Functions refused the request";
    if (code === "StateMachineDoesNotExist") throw new ApiError(404, "STATE_MACHINE_NOT_FOUND", "The state machine does not exist");
    if (code === "ExecutionDoesNotExist") throw new ApiError(404, "EXECUTION_NOT_FOUND", "The execution does not exist");
    if (code === "StateMachineAlreadyExists") throw new ApiError(409, "STATE_MACHINE_EXISTS", "A state machine with this name already exists");
    if (code === "InvalidDefinition") throw new ApiError(400, "INVALID_DEFINITION", message);
    if (code === "TaskDoesNotExist" || code === "InvalidToken") throw new ApiError(400, "TASK_TOKEN_INVALID", "No task waits for this token");
    if (code === "TaskTimedOut") throw new ApiError(409, "EXECUTION_NOT_RUNNING", "The task this token belongs to has ended");
    if (code === "ExecutionNotRedrivable") throw new ApiError(409, "EXECUTION_NOT_REDRIVABLE", message);
    if (/^(InvalidArn|InvalidName|InvalidExecutionInput|InvalidOutput|InvalidLoggingConfiguration|ValidationException|AccessDeniedException|StateMachineTypeNotSupported|StateMachineDeleting|ExecutionAlreadyExists|ExecutionLimitExceeded|InvalidTracingConfiguration|ConflictException|ServiceQuotaExceededException)$/.test(code))
      throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}
