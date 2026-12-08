export type TCheckResult = "pass" | "fail" | "info";
export type TCheck = { step: string; result: TCheckResult; text: string };

export type TUserPoolSummary = { id: string; name: string; created: string | null; modified: string | null };

export type TPasswordPolicy = {
  minLength: number;
  requireUppercase: boolean;
  requireLowercase: boolean;
  requireNumbers: boolean;
  requireSymbols: boolean;
  temporaryDays: number;
};

export type TPoolClient = {
  id: string;
  name: string;
  /** Whether it has a secret. The secret itself never leaves the console's server. */
  hasSecret: boolean;
  flows: string[];
  oauthFlows: string[];
  scopes: string[];
  callbackUrls: string[];
  accessSeconds: number;
  idSeconds: number;
  refreshSeconds: number;
  /** How the console signs in with it: InitiateAuth, AdminInitiateAuth, or not at all. */
  signIn: "user" | "admin" | null;
};

export type TPoolGroup = { name: string; description: string; precedence: number | null; roleArn: string | null; created: string | null };

/** A Lambda trigger, and whether the function lets Cognito call it. */
export type TTrigger = {
  name: string;
  label: string;
  functionArn: string;
  functionName: string;
  exists: boolean;
  /** True when the function's policy lets cognito-idp.amazonaws.com call it (for this pool). */
  allowed: boolean;
};

export type TResourceServer = { identifier: string; name: string; scopes: { name: string; description: string }[] };

export type TUserPool = {
  id: string;
  name: string;
  arn: string;
  created: string | null;
  modified: string | null;
  /** The issuer in the emulator's tokens, and where their keys are. */
  issuer: string;
  jwksUrl: string;
  /** The issuer the same pool has on AWS. */
  awsIssuer: string;
  usernameAttributes: string[];
  autoVerified: string[];
  adminCreateOnly: boolean;
  mfa: string;
  deletionProtection: boolean;
  estimatedUsers: number;
  passwordPolicy: TPasswordPolicy;
  customAttributes: { name: string; type: string; mutable: boolean }[];
  clients: TPoolClient[];
  groups: TPoolGroup[];
  triggers: TTrigger[];
  domain: { domain: string; tokenUrl: string } | null;
  resourceServers: TResourceServer[];
  tags: { key: string; value: string }[];
};

export type TPoolUser = {
  username: string;
  sub: string | null;
  email: string | null;
  emailVerified: boolean;
  status: string;
  enabled: boolean;
  groups: string[];
  attributes: { name: string; value: string }[];
  created: string | null;
  modified: string | null;
};

export type TDecodedToken = { header: Record<string, unknown>; claims: Record<string, unknown> };

export type TSignInResult = {
  result: "signed-in" | "challenge" | "refused";
  verdict: string;
  checks: TCheck[];
  /** InitiateAuth or AdminInitiateAuth, with the flow. */
  flow: string | null;
  challenge: string | null;
  /** The tokens, for this page only: the console never stores them. */
  idToken: string | null;
  accessToken: string | null;
  hasRefreshToken: boolean;
  expiresIn: number | null;
  id: TDecodedToken | null;
  access: TDecodedToken | null;
};

export type TIdentityRole = {
  arn: string;
  name: string;
  exists: boolean;
  /** What the trust policy allows, against what Cognito needs. */
  checks: TCheck[];
  trust: string | null;
  /** Policies that use ${cognito-identity.amazonaws.com:sub}, which the emulator doesn't replace. */
  subVariable: string[];
};

export type TIdentityPoolSummary = { id: string; name: string };

export type TIdentityProvider = { providerName: string; poolId: string; clientId: string };

export type TIdentityPool = {
  id: string;
  name: string;
  allowUnauthenticated: boolean;
  classicFlow: boolean;
  providers: TIdentityProvider[];
  authenticated: TIdentityRole | null;
  unauthenticated: TIdentityRole | null;
  /** The trust policy a role for this pool needs, ready to paste. */
  trustTemplate: string;
  tags: { key: string; value: string }[];
};

export type TCredentialsResult = {
  result: "granted" | "refused";
  verdict: string;
  checks: TCheck[];
  identityId: string | null;
  roleArn: string | null;
  /** Who AWS says the credentials are, from GetCallerIdentity. */
  callerArn: string | null;
  /** The access key ID only: the secret key and session token stay on the console's server. */
  accessKeyId: string | null;
  expiration: string | null;
};
