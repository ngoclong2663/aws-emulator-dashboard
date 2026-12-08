import type { TStatus } from "@/components/console/StatusIndicator";

import type { TExecutionStatus, TMachineType, TStepStatus } from "../types";

export const MACHINES_HREF = "/stepfunctions";
export const machineHref = (arn: string) => `/stepfunctions/machine?arn=${encodeURIComponent(arn)}`;
export const executionHref = (arn: string) => `/stepfunctions/execution?arn=${encodeURIComponent(arn)}`;
export const roleHref = (name: string) => `/iam/roles/${encodeURIComponent(name)}`;
export { functionHref } from "@/features/lambda/components/parts";
export { logGroupHref } from "@/features/cloudwatch/lib/cloudwatch";

export const TYPE_LABELS: Record<TMachineType, string> = { STANDARD: "Standard", EXPRESS: "Express" };

export const STATUS_TYPES: Record<TExecutionStatus, TStatus> = {
  RUNNING: "pending",
  SUCCEEDED: "success",
  FAILED: "error",
  TIMED_OUT: "error",
  ABORTED: "stopped",
  PENDING_REDRIVE: "pending",
};

export const STATUS_LABELS: Record<TExecutionStatus, string> = {
  RUNNING: "Running",
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
  TIMED_OUT: "Timed out",
  ABORTED: "Aborted",
  PENDING_REDRIVE: "Redriving",
};

export const STEP_TYPES: Record<TStepStatus, TStatus> = { succeeded: "success", caught: "warning", failed: "error", running: "pending" };
export const STEP_LABELS: Record<TStepStatus, string> = { succeeded: "Succeeded", caught: "Caught", failed: "Failed", running: "Running" };

/** A duration in words: 840 ms, 2.4 s, 3 min 5 s. */
export function durationText(ms: number | null): string {
  if (ms === null) return "-";
  if (ms < 1000) return `${ms.toLocaleString("en-US")} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** Pretty-prints JSON text; anything else as it came. */
export function prettyJson(text: string | null): string {
  if (text === null) return "";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** A sample definition for a new state machine: one Pass state, which runs without a role's help. */
export const SAMPLE_DEFINITION = JSON.stringify(
  {
    Comment: "Says hello, then ends",
    StartAt: "Hello",
    States: { Hello: { Type: "Pass", Result: { message: "Hello from Step Functions" }, End: true } },
  },
  null,
  2,
);
