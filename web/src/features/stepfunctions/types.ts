export type TMachineType = "STANDARD" | "EXPRESS";
export type TExecutionStatus = "RUNNING" | "SUCCEEDED" | "FAILED" | "TIMED_OUT" | "ABORTED" | "PENDING_REDRIVE";

export type TCheckResult = "pass" | "fail" | "info";
export type TCheck = { step: string; result: TCheckResult; text: string };

export type TMachineSummary = { arn: string; name: string; type: TMachineType; created: string | null };

export type TCatch = { errors: string[]; next: string };

/** One state of the definition, in the order a run meets them. */
export type TStateInfo = {
  name: string;
  type: string;
  /** 0 for the top level; 1 inside a Parallel branch or a Map's steps, and so on. */
  depth: number;
  /** The Parallel or Map state that holds it. */
  parent: string | null;
  next: string[];
  end: boolean;
  /** Never reached from StartAt. */
  unreachable: boolean;
  resource: string | null;
  /** What the task calls, in words: "Lambda function p24-fn", "SQS queue p24-q". */
  target: string | null;
  waitsForToken: boolean;
  retry: string[];
  catches: TCatch[];
  timeoutSeconds: number | null;
};

export type TDecision = "allowed" | "implicitDeny" | "explicitDeny";

/** Whether the role may do what a task needs, from the IAM policy simulator. */
export type TRoleCheck = { action: string; resource: string; decision: TDecision; states: string[] };

export type TExecutionSummary = { arn: string; name: string; status: TExecutionStatus; start: string | null; stop: string | null; redriveCount: number };

export type TMachineVersion = { arn: string; version: string; created: string | null };
export type TMachineAlias = { name: string; arn: string; routes: { version: string; weight: number }[] };

export type TMachine = {
  arn: string;
  name: string;
  type: TMachineType;
  status: string;
  created: string | null;
  description: string;
  roleArn: string;
  roleName: string;
  /** False when the role doesn't exist: every task fails. */
  roleExists: boolean;
  definition: string;
  /** Why the definition couldn't be read, or null. */
  invalid: string | null;
  startAt: string;
  timeoutSeconds: number | null;
  states: TStateInfo[];
  role: TRoleCheck[];
  logging: { level: string; includeExecutionData: boolean; logGroup: string | null };
  executions: TExecutionSummary[];
  versions: TMachineVersion[];
  aliases: TMachineAlias[];
  tags: { key: string; value: string }[];
};

export type TAttempt = { started: string | null; ended: string | null; ok: boolean; error: string | null; cause: string | null };

export type TStepStatus = "succeeded" | "caught" | "failed" | "running";

/** One state as the execution went through it, from the history. */
export type TStep = {
  name: string;
  type: string;
  depth: number;
  /** The Map iteration it ran in, or null. */
  iteration: number | null;
  status: TStepStatus;
  entered: string | null;
  exited: string | null;
  ms: number | null;
  input: string | null;
  output: string | null;
  attempts: TAttempt[];
};

export type TWaiting = { state: string; tokens: string[]; since: string | null };

export type TExecution = {
  arn: string;
  name: string;
  machineArn: string;
  machineName: string;
  status: TExecutionStatus;
  start: string | null;
  stop: string | null;
  ms: number | null;
  input: string | null;
  output: string | null;
  error: string | null;
  cause: string | null;
  redriveCount: number;
  redrivable: boolean;
  steps: TStep[];
  events: number;
  waiting: TWaiting | null;
  verdict: string;
  checks: TCheck[];
  /** The failed function's log lines, newest last. */
  log: string[];
};

export type TStartResult = {
  arn: string;
  /** Express state machines run synchronously: the result is here, with no execution page. */
  sync: boolean;
  status: TExecutionStatus | null;
  output: string | null;
  error: string | null;
  cause: string | null;
  ms: number | null;
  log: string[];
};

export type TTestStateResult = { status: string; output: string | null; error: string | null; cause: string | null; nextState: string | null };
