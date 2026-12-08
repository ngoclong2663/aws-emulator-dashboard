export type { TCheck } from "@/features/cloudtrail/types";
import type { TCheck } from "@/features/cloudtrail/types";

/** "DynamoDB", "S3", "EBS", "EFS", … as AWS Backup names them. */
export type TResourceType = string;

/** A resource AWS Backup can protect, read from its own service. */
export type TResource = {
  arn: string;
  type: TResourceType;
  name: string;
  tags: Record<string, string>;
  /** Whether the emulator restores this type (only DynamoDB). */
  restorable: boolean;
};

export type TVaultLock = { minDays: number | null; maxDays: number | null; /** When the lock became permanent (compliance mode), or null in governance mode. */ lockDate: string | null };

export type TVault = {
  name: string;
  arn: string;
  created: string | null;
  recoveryPoints: number;
  encryptionKey: string | null;
  locked: boolean;
  lock: TVaultLock | null;
};

export type TRecoveryPoint = {
  arn: string;
  vault: string;
  resourceArn: string;
  resourceType: TResourceType;
  resourceName: string;
  status: string;
  created: string | null;
  completed: string | null;
  bytes: number;
  coldAfterDays: number | null;
  deleteAfterDays: number | null;
  restorable: boolean;
};

export type TVaultDetail = TVault & { points: TRecoveryPoint[]; policy: string | null };

export type TRule = {
  name: string;
  vault: string;
  schedule: string | null;
  startWindowMinutes: number | null;
  completionWindowMinutes: number | null;
  coldAfterDays: number | null;
  deleteAfterDays: number | null;
};

export type TPlanSummary = { id: string; arn: string; name: string; version: string; created: string | null; lastRun: string | null; ruleCount: number };

export type TSelection = {
  id: string;
  name: string;
  roleArn: string;
  resources: string[];
  tags: { key: string; value: string }[];
  /** Resources it picks now: by ARN, or by tag. */
  matches: TResource[];
};

export type TPlan = Omit<TPlanSummary, "ruleCount"> & { rules: TRule[]; selections: TSelection[]; checks: TCheck[] };

export type TJobKind = "backup" | "restore" | "copy";

export type TJobSummary = {
  kind: TJobKind;
  id: string;
  state: string;
  message: string | null;
  resourceArn: string | null;
  resourceType: TResourceType | null;
  resourceName: string | null;
  vault: string | null;
  /** A copy's target vault. */
  targetVault: string | null;
  recoveryPointArn: string | null;
  roleArn: string | null;
  created: string | null;
  completed: string | null;
  bytes: number;
  /** A restore's new resource. */
  createdResourceArn: string | null;
};

export type TJob = TJobSummary & { verdict: string; checks: TCheck[] };
