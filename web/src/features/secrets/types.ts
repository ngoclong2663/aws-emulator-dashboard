/** Shapes returned by `/api/v1/secrets/...`. Mirrors the contract in pdm/epic6_parameter_store. */

export type TTag = { key: string; value: string };

export type TSecretSummary = {
  name: string;
  arn: string;
  description: string | null;
  createdAt: string | null;
  lastChangedAt: string | null;
  lastAccessedAt: string | null;
  /** When deletion was requested; null while the secret is active. */
  deletedAt: string | null;
  tags: TTag[];
};

export type TSecretDetails = TSecretSummary & { rotationEnabled: boolean };

export type TSecretValue = {
  versionId: string;
  stages: string[];
  createdAt: string | null;
  /** Null when the secret is binary. */
  value: string | null;
  /** Base64; null when the secret is text. */
  binary: string | null;
};

export type TSecretVersion = { id: string; stages: string[]; createdAt: string | null };
