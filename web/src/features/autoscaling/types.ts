/** Shapes returned by `/api/v1/autoscaling/...`. Mirrors the contract in pdm/epic22_auto_scaling. */

import type { TAlarmState } from "@/features/cloudwatch/types";

export type TTag = { key: string; value: string; propagate: boolean };

export type TGroupInstance = {
  id: string;
  zone: string;
  /** Pending, Pending:Wait, InService, Standby, Terminating:Wait, Warmed:Stopped… */
  lifecycle: string;
  /** Healthy or Unhealthy. */
  health: string;
  type: string | null;
  /** The launch template version it was launched from. */
  templateVersion: string | null;
  protectedFromScaleIn: boolean;
};

export type TGroup = {
  name: string;
  arn: string;
  min: number;
  desired: number;
  max: number;
  instances: TGroupInstance[];
  /** EC2 or ELB. */
  healthCheckType: string;
  healthCheckGrace: number;
  defaultCooldown: number;
  /** `version` is "$Latest", "$Default" or a number. */
  template: { id: string; name: string; version: string } | null;
  zones: string[];
  subnetIds: string[];
  targetGroupArns: string[];
  suspended: string[];
  metricsEnabled: boolean;
  /** "Delete in progress" while a group is deleted. */
  status: string | null;
  createdAt: string | null;
  tags: TTag[];
};

/** An alarm that runs a policy, read from its actions. */
export type TPolicyAlarm = {
  name: string;
  state: TAlarmState;
  /** The state that runs the policy. */
  on: TAlarmState;
  condition: string;
  threshold: number | null;
  updatedAt: string | null;
  actionsEnabled: boolean;
  /** Whether CloudWatch holds the alarm's metric with its dimensions; null when not checked (metric math). */
  hasData: boolean | null;
};

export type TStep = { lower: number | null; upper: number | null; adjustment: number };

export type TTargetTracking = {
  value: number;
  /** ASGAverageCPUUtilization…, or null for a custom metric. */
  predefined: string | null;
  /** A custom metric: one metric, or metric math. */
  custom: { namespace: string; name: string; stat: string; dimensions: { name: string; value: string }[] } | null;
  math: boolean;
  disableScaleIn: boolean;
};

export type TPolicy = {
  name: string;
  arn: string;
  /** TargetTrackingScaling, StepScaling, SimpleScaling or PredictiveScaling. */
  type: string;
  /** ChangeInCapacity, ExactCapacity or PercentChangeInCapacity. */
  adjustmentType: string | null;
  scalingAdjustment: number | null;
  minAdjustmentMagnitude: number | null;
  cooldown: number | null;
  warmup: number | null;
  steps: TStep[];
  target: TTargetTracking | null;
  enabled: boolean;
  alarms: TPolicyAlarm[];
  /** What will make it act, and what the emulator does differently. */
  explain: string[];
};

export type TScheduledAction = {
  name: string;
  arn: string;
  /** The next start, ISO 8601. */
  startTime: string | null;
  endTime: string | null;
  recurrence: string | null;
  timeZone: string | null;
  min: number | null;
  max: number | null;
  desired: number | null;
};

export type THook = {
  name: string;
  /** autoscaling:EC2_INSTANCE_LAUNCHING or …TERMINATING. */
  transition: string;
  heartbeatTimeout: number;
  globalTimeout: number;
  /** CONTINUE or ABANDON. */
  defaultResult: string;
  notificationTarget: string | null;
  roleArn: string | null;
};

export type TWarmPool = { state: string; min: number; maxPrepared: number | null; instances: TGroupInstance[] };

export type TRefresh = {
  id: string;
  /** Pending, InProgress, Successful, Failed, Cancelling, Cancelled… */
  status: string;
  percent: number;
  toUpdate: number;
  reason: string | null;
  startedAt: string | null;
  endedAt: string | null;
  minHealthy: number | null;
  warmup: number | null;
};

/** What started an activity, read from its cause. */
export type TTrigger = {
  kind: "alarm" | "policy" | "schedule" | "user" | "health" | "standby" | "refresh" | "create" | "other";
  alarm: string | null;
  policy: string | null;
  schedule: string | null;
  /** The desired capacity's change, when the cause names one. */
  from: number | null;
  to: number | null;
};

export type TActivity = {
  id: string;
  /** Successful, InProgress, MidLifecycleAction, Failed, Cancelled… */
  status: string;
  description: string;
  cause: string;
  message: string | null;
  progress: number | null;
  startedAt: string | null;
  endedAt: string | null;
  trigger: TTrigger;
};

export type TGroupDetails = TGroup & {
  /** The VPC of its subnets; null when they no longer exist. */
  vpcId: string | null;
  policies: TPolicy[];
  scheduled: TScheduledAction[];
  hooks: THook[];
  warmPool: TWarmPool | null;
  refreshes: TRefresh[];
  activities: TActivity[];
  /** Why the group has its capacity, and what holds it. */
  explain: string[];
};
