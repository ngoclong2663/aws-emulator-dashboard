import type { TUserPool } from "../types";
import type { TUserPoolBody } from "../schemas/cognito-schemas";
import { TRIGGER_NAMES } from "../schemas/cognito-schemas";

export const POOLS_HREF = "/cognito";
export const IDENTITY_POOLS_HREF = "/cognito/identity-pools";
export const poolHref = (id: string) => `/cognito/pool?id=${encodeURIComponent(id)}`;
export const identityPoolHref = (id: string) => `/cognito/identity-pool?id=${encodeURIComponent(id)}`;
export { functionHref } from "@/features/lambda/components/parts";
export { roleHref } from "@/features/stepfunctions/lib/stepfunctions";

export const TRIGGER_LABELS: Record<(typeof TRIGGER_NAMES)[number], string> = {
  PreSignUp: "Pre sign-up",
  CustomMessage: "Custom message",
  PostConfirmation: "Post confirmation",
  PreAuthentication: "Pre authentication",
  PreTokenGeneration: "Pre token generation",
  PostAuthentication: "Post authentication",
  UserMigration: "User migration",
};

export const FLOW_LABELS: Record<string, string> = {
  ALLOW_USER_PASSWORD_AUTH: "Password (USER_PASSWORD_AUTH)",
  ALLOW_ADMIN_USER_PASSWORD_AUTH: "Password, as an administrator (ADMIN_USER_PASSWORD_AUTH)",
  ALLOW_REFRESH_TOKEN_AUTH: "Refresh tokens",
  ALLOW_USER_SRP_AUTH: "SRP (USER_SRP_AUTH)",
  ALLOW_CUSTOM_AUTH: "Custom challenges",
  ALLOW_USER_AUTH: "Choice-based sign-in (USER_AUTH)",
};

export const STATUS_LABELS: Record<string, string> = {
  CONFIRMED: "Confirmed",
  UNCONFIRMED: "Unconfirmed",
  FORCE_CHANGE_PASSWORD: "Must change password",
  RESET_REQUIRED: "Reset required",
  ARCHIVED: "Archived",
  COMPROMISED: "Compromised",
  EXTERNAL_PROVIDER: "External provider",
};

/** The pool's settings as the body PUT /cognito/user-pools takes: an update sends them all. */
export function poolBodyOf(p: TUserPool): TUserPoolBody {
  return {
    id: p.id,
    name: p.name,
    usernameAttributes: p.usernameAttributes.filter((a): a is "email" | "phone_number" => a === "email" || a === "phone_number"),
    ...p.passwordPolicy,
    adminCreateOnly: p.adminCreateOnly,
    deletionProtection: p.deletionProtection,
    triggers: p.triggers
      .filter((t): t is typeof t & { name: (typeof TRIGGER_NAMES)[number] } => (TRIGGER_NAMES as readonly string[]).includes(t.name))
      .map((t) => ({ name: t.name, functionArn: t.functionArn })),
  };
}

/** "1 hour", "30 days". */
export function secondsText(s: number): string {
  const unit = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
  if (s % 86_400 === 0) return unit(s / 86_400, "day");
  if (s % 3600 === 0) return unit(s / 3600, "hour");
  if (s % 60 === 0) return unit(s / 60, "minute");
  return unit(s, "second");
}

/** The password policy in words. */
export const policyText = (p: TUserPool["passwordPolicy"]) =>
  [`At least ${p.minLength} characters`, p.requireLowercase && "a lowercase letter", p.requireUppercase && "an uppercase letter", p.requireNumbers && "a number", p.requireSymbols && "a symbol"].filter(Boolean).join(", ");
