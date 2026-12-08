import type { TStatus } from "@/components/console/StatusIndicator";

import type { TPolicy, TStep } from "../types";

export const groupHref = (name: string) => `/ec2/auto-scaling-groups/view?name=${encodeURIComponent(name)}`;
export const GROUPS_HREF = "/ec2/auto-scaling-groups";

/** "...:autoScalingGroupName/<group>:policyName/<policy>" → the group's name. */
export const groupOfPolicyArn = (arn: string) => arn.match(/:autoScalingGroupName\/(.+?):policyName\//)?.[1] ?? null;

export function lifecycleType(state: string): TStatus {
  if (state === "InService") return "success";
  if (state.endsWith(":Wait") || state.startsWith("Pending") || state.endsWith(":Proceed")) return "pending";
  if (state.startsWith("Terminat") || state === "Detaching") return "stopped";
  if (state === "Standby" || state.startsWith("EnteringStandby") || state.startsWith("Warmed")) return "info";
  return "info";
}

export const healthType = (h: string): TStatus => (h === "Healthy" ? "success" : h === "Unhealthy" ? "error" : "info");

export function activityType(status: string): TStatus {
  if (status === "Successful") return "success";
  if (status === "Failed") return "error";
  if (status === "Cancelled") return "stopped";
  return "pending";
}

export const ACTIVITY_LABELS: Record<string, string> = { MidLifecycleAction: "Waiting for a hook", InProgress: "In progress", WaitingForSpotInstanceId: "Waiting", PreInService: "Starting" };

export function refreshType(status: string): TStatus {
  if (status === "Successful") return "success";
  if (status === "Failed" || status === "RollbackFailed") return "error";
  if (status === "Cancelled" || status === "RollbackSuccessful") return "stopped";
  return "pending";
}

export const POLICY_LABELS: Record<string, string> = { TargetTrackingScaling: "Target tracking", StepScaling: "Step scaling", SimpleScaling: "Simple scaling", PredictiveScaling: "Predictive" };
export const TRANSITION_LABELS: Record<string, string> = { "autoscaling:EC2_INSTANCE_LAUNCHING": "Launching", "autoscaling:EC2_INSTANCE_TERMINATING": "Terminating" };
export const PREDEFINED_LABELS: Record<string, string> = {
  ASGAverageCPUUtilization: "Average CPU utilization",
  ASGAverageNetworkIn: "Average network in (bytes)",
  ASGAverageNetworkOut: "Average network out (bytes)",
  ALBRequestCountPerTarget: "Requests per target",
};
export const ADJUSTMENT_LABELS: Record<string, string> = { ChangeInCapacity: "Add or remove instances", ExactCapacity: "Set the capacity to", PercentChangeInCapacity: "Add or remove a percentage" };
export const PROCESS_HINTS: Record<string, string> = {
  Launch: "Start instances to reach the desired capacity",
  Terminate: "Stop instances above the desired capacity",
  AddToLoadBalancer: "Register new instances in the target groups",
  AlarmNotification: "Let alarms run the scaling policies",
  AZRebalance: "Even out instances between zones",
  HealthCheck: "Check the instances' health",
  InstanceRefresh: "Go on with an instance refresh",
  ReplaceUnhealthy: "Replace unhealthy instances",
  ScheduledActions: "Run scheduled actions",
};

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** "+2", "set to 3" or "+50%". */
export function adjustmentText(type: string | null, n: number): string {
  if (type === "ExactCapacity") return `set to ${n}`;
  if (type === "PercentChangeInCapacity") return `${signed(n)}%`;
  return signed(n);
}

/** "from 0 to 10: +1", bounds relative to the alarm's threshold. */
export function stepText(s: TStep, type: string | null): string {
  const lower = s.lower === null ? "-∞" : String(s.lower);
  const upper = s.upper === null ? "+∞" : String(s.upper);
  return `${lower} to ${upper}: ${adjustmentText(type, s.adjustment)}`;
}

/** One line on what the policy does when it runs. */
export function policySummary(p: TPolicy): string {
  if (p.target) {
    const metric = p.target.predefined ? (PREDEFINED_LABELS[p.target.predefined] ?? p.target.predefined) : p.target.custom ? `${p.target.custom.stat} of ${p.target.custom.namespace} ${p.target.custom.name}` : "Metric math";
    return `${metric} at ${p.target.value}`;
  }
  if (p.type === "StepScaling") return p.steps.map((s) => stepText(s, p.adjustmentType)).join("; ");
  if (p.scalingAdjustment !== null) return adjustmentText(p.adjustmentType, p.scalingAdjustment);
  return "-";
}
