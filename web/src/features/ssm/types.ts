/** Shapes returned by `/api/v1/ssm/...`. Mirrors the contract in pdm/epic6_parameter_store. */

export type TParameterType = "String" | "StringList" | "SecureString";
export type TParameterTier = "Standard" | "Advanced";
export type TTag = { key: string; value: string };

export type TParameterSummary = {
  name: string;
  arn: string;
  type: TParameterType;
  tier: string;
  version: number;
  description: string | null;
  lastModifiedAt: string | null;
};

export type TParameterDetails = TParameterSummary & { lastModifiedBy: string | null; tags: TTag[] };

export type TParameterValue = {
  name: string;
  type: TParameterType;
  version: number;
  value: string;
  /** True for a SecureString read without decryption: `value` is ciphertext. */
  encrypted: boolean;
};

export type TParameterVersion = {
  version: number;
  /** Null for SecureString: read it from `/ssm/parameter/value` with the version as selector. */
  value: string | null;
  labels: string[];
  tier: string;
  lastModifiedAt: string | null;
  lastModifiedBy: string | null;
};

export type TExportFormat = "env" | "json";
export type TExport = {
  content: string;
  count: number;
  /** Variable names produced by more than one parameter (`.env` only); the last one wins. */
  duplicates: string[];
};
