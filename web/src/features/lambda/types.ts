import type { TAccess } from "@/features/events/types";

/** Environment values are never in it. */
export type TFunctionSummary = {
  name: string;
  arn: string;
  /** Null for a container image. */
  runtime: string | null;
  /** Whether the emulator can run it. */
  runnable: boolean;
  handler: string | null;
  memoryMb: number;
  timeoutSeconds: number;
  codeSize: number;
  lastModified: string | null;
  description: string | null;
  packageType: string;
};

export type TMapping = {
  uuid: string;
  sourceArn: string | null;
  functionArn: string | null;
  state: string | null;
  batchSize: number | null;
  lastResult: string | null;
};

export type TRuleTrigger = { bus: string; name: string; arn: string; access: Exclude<TAccess, null> };

export type TFunctionUrl = { url: string; authType: string };

export type TPermission = { sid: string | null; principal: string; sourceArn: string | null };

export type TFunctionDetails = TFunctionSummary & {
  role: string | null;
  state: string | null;
  stateReason: string | null;
  lastUpdateStatus: string | null;
  /** Only the names: a value may be a secret. */
  environmentNames: string[];
  logGroup: string;
  architectures: string[];
  mappings: TMapping[];
  rules: TRuleTrigger[];
  urls: TFunctionUrl[];
  permissions: TPermission[];
};

export type TEnvironment = { variables: Record<string, string> };

export type TLogEvent = { time: string; message: string };

/** `exists` false: nothing was ever written, often because the role may not write logs. */
export type TLogEvents = { group: string; exists: boolean; events: TLogEvent[] };

export type TInvokeResult = { statusCode: number; functionError: string | null; payload: string; log: string | null };

export type TSourceTrigger = { uuid: string; functionName: string; state: string | null; batchSize: number | null };
