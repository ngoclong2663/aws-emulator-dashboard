export type { TCheck, TCheckResult } from "@/features/cloudtrail/types";
import type { TCheck } from "@/features/cloudtrail/types";

export type TCompliance = "COMPLIANT" | "NON_COMPLIANT" | "INSUFFICIENT_DATA" | "NOT_APPLICABLE";

export type TRecorder = {
  name: string;
  roleArn: string;
  roleName: string;
  allSupported: boolean;
  types: string[];
  recording: boolean;
  lastStatus: string | null;
  lastError: string | null;
  lastStart: string | null;
  lastStop: string | null;
};

export type TChannel = { name: string; bucket: string; prefix: string | null; topicArn: string | null };

export type TTypeCount = { type: string; label: string; count: number };

export type TConfigStatus = {
  recorder: TRecorder | null;
  channel: TChannel | null;
  counts: TTypeCount[];
  ruleCount: number;
  verdict: string;
  checks: TCheck[];
  /** The statements Config needs in the channel's bucket policy, when there is a channel. */
  neededPolicy: string | null;
  policyOk: boolean | null;
};

export type TRuleSummary = {
  name: string;
  arn: string;
  owner: string;
  identifier: string;
  /** "S3 bucket versioning enabled", or the identifier. */
  label: string;
  compliance: TCompliance | null;
  nonCompliant: number;
  lastEvaluation: string | null;
  lastError: string | null;
  /** Whether the emulator gives this managed rule an answer: null for rules the console doesn't know. */
  answers: boolean | null;
};

export type TRuleResult = {
  type: string;
  typeLabel: string;
  id: string;
  name: string;
  compliance: TCompliance;
  time: string | null;
  /** What decided it, read from the resource: "Versioning was never turned on". */
  reason: string | null;
  href: string | null;
};

export type TRule = TRuleSummary & {
  description: string;
  params: { key: string; value: string }[];
  scopeTypes: string[];
  trigger: string;
  results: TRuleResult[];
  verdict: string;
  checks: TCheck[];
  tags: { key: string; value: string }[];
};

export type TResourceSummary = { type: string; typeLabel: string; id: string; name: string; href: string | null; compliance: TCompliance | null };

export type TConfigItem = { time: string | null; status: string; configuration: string | null; supplementary: string | null; tags: { key: string; value: string }[] };

export type TResource = TResourceSummary & {
  arn: string | null;
  history: TConfigItem[];
  rules: { rule: string; compliance: TCompliance; time: string | null; reason: string | null }[];
};
