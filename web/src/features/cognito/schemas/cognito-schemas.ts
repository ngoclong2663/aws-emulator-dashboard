import { z } from "zod";

/** The triggers the console sets, in the order a sign-up and a sign-in meet them. */
export const TRIGGER_NAMES = ["PreSignUp", "CustomMessage", "PostConfirmation", "PreAuthentication", "PreTokenGeneration", "PostAuthentication", "UserMigration"] as const;
export const AUTH_FLOWS = ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_ADMIN_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH", "ALLOW_USER_SRP_AUTH"] as const;
export const OAUTH_FLOWS = ["client_credentials", "code", "implicit"] as const;
export const USERNAME_ATTRIBUTES = ["email", "phone_number"] as const;
export const USER_ACTIONS = ["confirm", "enable", "disable", "set-password", "add-to-group", "remove-from-group"] as const;

const poolId = z
  .string()
  .trim()
  .regex(/^[\w-]+_[0-9a-zA-Z]+$/, "A user pool ID, like us-east-1_AbC123");
const clientId = z
  .string()
  .trim()
  .regex(/^[\w+]{1,128}$/, "An app client ID");
const identityPoolId = z
  .string()
  .trim()
  .regex(/^[\w-]+:[0-9a-f-]+$/, "An identity pool ID, like us-east-1:1234…");
const username = z.string().trim().min(1, "Enter a username").max(128, "At most 128 characters");
const password = z.string().min(1, "Enter a password").max(256, "At most 256 characters");
const roleArn = z
  .string()
  .trim()
  .regex(/^arn:aws:iam::\d{12}:role\/[\w+=,.@/-]{1,512}$/, "Pick a role");
const functionArn = z
  .string()
  .trim()
  .regex(/^arn:aws:lambda:[a-z0-9-]+:\d{12}:function:[\w-]{1,64}(:[\w$-]+)?$/, "Pick a function");
const groupName = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{M}\p{S}\p{N}\p{P}]{1,128}$/u, "At most 128 characters, no spaces");
const whole = (min: number, max: number) => z.number({ error: "Enter a number" }).int("A whole number").min(min, `At least ${min}`).max(max, `At most ${max.toLocaleString("en-US")}`);

export const poolQuerySchema = z.object({ id: poolId });
export const usersQuerySchema = z.object({ poolId, filter: z.string().trim().max(256, "At most 256 characters").default("") });
export const identityPoolQuerySchema = z.object({ id: identityPoolId });

export const signInSchema = z.object({
  poolId,
  clientId,
  username,
  password,
  newPassword: z.string().min(1, "Enter a new password").max(256, "At most 256 characters").optional(),
});

export const credentialsSchema = z.object({
  identityPoolId,
  idToken: z
    .string()
    .trim()
    .max(16_384, "At most 16,384 characters")
    .regex(/^[\w-]+\.[\w-]+\.[\w-]+$/, "An ID token: three base64url parts separated by dots"),
});

export const userPoolSchema = z.object({
  id: poolId.optional(),
  name: z
    .string()
    .trim()
    .regex(/^[\w\s+=,.@-]{1,128}$/, "Letters, digits, spaces and + = , . @ - _, at most 128"),
  usernameAttributes: z.array(z.enum(USERNAME_ATTRIBUTES)).max(2),
  minLength: whole(6, 99),
  requireUppercase: z.boolean(),
  requireLowercase: z.boolean(),
  requireNumbers: z.boolean(),
  requireSymbols: z.boolean(),
  temporaryDays: whole(0, 365),
  adminCreateOnly: z.boolean(),
  deletionProtection: z.boolean(),
  triggers: z
    .array(z.object({ name: z.enum(TRIGGER_NAMES), functionArn }))
    .max(TRIGGER_NAMES.length)
    .refine((t) => new Set(t.map((x) => x.name)).size === t.length, "One function per trigger"),
});

export const clientSchema = z
  .object({
    poolId,
    id: clientId.optional(),
    name: z
      .string()
      .trim()
      .regex(/^[\w\s+=,.@-]{1,128}$/, "Letters, digits, spaces and + = , . @ - _, at most 128"),
    generateSecret: z.boolean(),
    flows: z.array(z.enum(AUTH_FLOWS)),
    oauthFlows: z.array(z.enum(OAUTH_FLOWS)),
    scopes: z.array(z.string().trim().min(1).max(256)).max(50, "At most 50 scopes"),
    callbackUrls: z.array(z.url({ error: "A URL, like https://example.com/callback" })).max(100),
    accessMinutes: whole(5, 1440),
    idMinutes: whole(5, 1440),
    refreshDays: whole(1, 3650),
  })
  .superRefine((v, ctx) => {
    if (v.oauthFlows.length && !v.scopes.length) ctx.addIssue({ code: "custom", path: ["scopes"], message: "OAuth flows need at least one scope" });
    if (v.oauthFlows.includes("client_credentials") && (v.oauthFlows.length > 1 || !v.generateSecret))
      ctx.addIssue({ code: "custom", path: ["oauthFlows"], message: "Client credentials needs a client secret, and can't be mixed with code or implicit" });
    if ((v.oauthFlows.includes("code") || v.oauthFlows.includes("implicit")) && !v.callbackUrls.length) ctx.addIssue({ code: "custom", path: ["callbackUrls"], message: "Code and implicit flows need a callback URL" });
  });

export const userSchema = z.object({
  poolId,
  username,
  email: z.union([z.email({ error: "An email address" }), z.literal("")]),
  emailVerified: z.boolean(),
  password,
  /** False: a temporary password, changed at the first sign-in. */
  permanent: z.boolean(),
});

export const userActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["confirm", "enable", "disable"]), poolId, username }),
  z.object({ action: z.literal("set-password"), poolId, username, password, permanent: z.boolean() }),
  z.object({ action: z.enum(["add-to-group", "remove-from-group"]), poolId, username, group: groupName }),
]);

export const groupSchema = z.object({
  poolId,
  name: groupName,
  description: z.string().trim().max(2048, "At most 2,048 characters"),
  precedence: z.number({ error: "Enter a number" }).int("A whole number").min(0, "0 or more").nullable(),
  roleArn: roleArn.nullable(),
});

export const domainSchema = z.object({
  poolId,
  domain: z
    .string()
    .trim()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, "Lowercase letters, digits and -, at most 63"),
});

export const resourceServerSchema = z.object({
  poolId,
  identifier: z
    .string()
    .trim()
    .regex(/^[\x21\x23-\x5B\x5D-\x7E]{1,256}$/, "No spaces, quotes or backslashes, at most 256"),
  name: z
    .string()
    .trim()
    .regex(/^[\w\s+=,.@-]{1,256}$/, "Letters, digits, spaces and + = , . @ - _"),
  scopes: z
    .array(
      z.object({
        name: z
          .string()
          .trim()
          .regex(/^[\x21\x23-\x2E\x30-\x5B\x5D-\x7E]{1,256}$/, "No spaces, quotes, slashes or backslashes"),
        description: z.string().trim().min(1, "Describe the scope").max(256, "At most 256 characters"),
      }),
    )
    .max(100, "At most 100 scopes"),
});

export const identityPoolSchema = z.object({
  id: identityPoolId.optional(),
  name: z
    .string()
    .trim()
    .regex(/^[\w ]{1,128}$/, "Letters, digits, spaces and _, at most 128"),
  allowUnauthenticated: z.boolean(),
  providers: z.array(z.object({ poolId, clientId })).max(10, "At most 10 providers"),
  authenticatedRoleArn: roleArn.nullable(),
  unauthenticatedRoleArn: roleArn.nullable(),
});

export const triggerPermissionSchema = z.object({
  poolId,
  functionName: z
    .string()
    .trim()
    .regex(/^[\w-]{1,64}$/, "A function name"),
});

export const clientDeleteSchema = z.object({ poolId, id: clientId });
export const userDeleteSchema = z.object({ poolId, username });
export const groupDeleteSchema = z.object({ poolId, name: groupName });
export const domainDeleteSchema = domainSchema;
export const resourceServerDeleteSchema = z.object({ poolId, identifier: resourceServerSchema.shape.identifier });

export type TSignInBody = z.infer<typeof signInSchema>;
export type TCredentialsBody = z.infer<typeof credentialsSchema>;
export type TUserPoolBody = z.infer<typeof userPoolSchema>;
export type TClientBody = z.infer<typeof clientSchema>;
export type TUserBody = z.infer<typeof userSchema>;
export type TUserActionBody = z.infer<typeof userActionSchema>;
export type TGroupBody = z.infer<typeof groupSchema>;
export type TDomainBody = z.infer<typeof domainSchema>;
export type TResourceServerBody = z.infer<typeof resourceServerSchema>;
export type TIdentityPoolBody = z.infer<typeof identityPoolSchema>;
export type TTriggerPermissionBody = z.infer<typeof triggerPermissionSchema>;
