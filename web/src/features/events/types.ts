export type TBus = { name: string; arn: string; description: string | null; ruleCount: number; hasPolicy: boolean; createdAt: string | null };

export type TRule = {
  name: string;
  bus: string;
  arn: string;
  description: string | null;
  /** ENABLED, DISABLED or ENABLED_WITH_ALL_CLOUDTRAIL_MANAGEMENT_EVENTS. */
  state: string;
  pattern: string | null;
  schedule: string | null;
  /** The AWS service that made it, such as an archive's. */
  managedBy: string | null;
  targets: string[];
};

/**
 * Whether the rule may send to a queue. "unknown": the queue's policy holds something the console
 * doesn't evaluate, or can't be read. Null: not a queue of this account.
 */
export type TAccess = "allowed" | "refused" | "missing" | "unknown" | null;

/** What the target receives: the event, a part of it, a constant, or a text made from it. */
export type TInputKind = "event" | "path" | "constant" | "transformer";

export type TTarget = {
  id: string;
  arn: string;
  roleArn: string | null;
  input: TInputKind;
  inputPath: string | null;
  deadLetterArn: string | null;
  deadLetterAccess: TAccess;
  retryAttempts: number | null;
  maxAgeSeconds: number | null;
  access: TAccess;
};

export type TRuleDetails = Omit<TRule, "targets"> & {
  roleArn: string | null;
  targets: TTarget[];
  /** Null: no delivery was recorded, so the emulator can't say. */
  failedLastHour: number | null;
};

/** Never in a list or in details: an input may hold a secret. */
export type TInput = { input: string | null };

export type TMatch = { name: string; state: string; matches: boolean; failedLastHour: number | null };

export type TArchive = { name: string; bus: string; state: string; pattern: string | null; retentionDays: number; sizeBytes: number; eventCount: number; createdAt: string | null };

export type TSchedule = { name: string; group: string; arn: string; state: string; expression: string; timezone: string; targetArn: string; createdAt: string | null };

export type TScheduleDetails = TSchedule & {
  description: string | null;
  startAt: string | null;
  endAt: string | null;
  /** Null: at the exact time. */
  flexibleMinutes: number | null;
  afterCompletion: string;
  roleArn: string;
  hasInput: boolean;
  deadLetterArn: string | null;
  retryAttempts: number | null;
  maxAgeSeconds: number | null;
  modifiedAt: string | null;
};
