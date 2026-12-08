import "server-only";

import {
  AdminListGroupsForUserCommand,
  DescribeUserPoolClientCommand,
  DescribeUserPoolCommand,
  ListGroupsCommand,
  ListResourceServersCommand,
  ListUserPoolClientsCommand,
  ListUserPoolsCommand,
  ListUsersCommand,
  type UserPoolClientType,
  type UserType,
} from "@aws-sdk/client-cognito-identity-provider";
import { GetFunctionConfigurationCommand, GetPolicyCommand } from "@aws-sdk/client-lambda";

import type { TPoolClient, TPoolUser, TTrigger, TUserPool, TUserPoolSummary } from "@/features/cognito/types";
import { getClients } from "@/server/emulator/clients";

import { codeOf, cognito, iso } from "./shared";

export const TRIGGER_LABELS: Record<string, string> = {
  PreSignUp: "Pre sign-up",
  CustomMessage: "Custom message",
  PostConfirmation: "Post confirmation",
  PreAuthentication: "Pre authentication",
  PreTokenGeneration: "Pre token generation",
  PostAuthentication: "Post authentication",
  UserMigration: "User migration",
  DefineAuthChallenge: "Define auth challenge",
  CreateAuthChallenge: "Create auth challenge",
  VerifyAuthChallengeResponse: "Verify auth challenge response",
};

export async function listPools(): Promise<{ pools: TUserPoolSummary[] }> {
  const { cognito: client } = await getClients();
  const pools: TUserPoolSummary[] = [];
  let token: string | undefined;
  do {
    const out = await cognito(() => client.send(new ListUserPoolsCommand({ MaxResults: 60, NextToken: token })));
    for (const p of out.UserPools ?? []) pools.push({ id: p.Id ?? "", name: p.Name ?? "", created: iso(p.CreationDate), modified: iso(p.LastModifiedDate) });
    token = out.NextToken;
  } while (token && pools.length < 600);
  pools.sort((a, b) => a.name.localeCompare(b.name));
  return { pools };
}

const UNIT_SECONDS: Record<string, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86_400 };

/** A client's settings, without its secret. */
export function clientOf(c: UserPoolClientType): TPoolClient {
  const units = c.TokenValidityUnits ?? {};
  const secs = (v: number | undefined, unit: string | undefined, fallback: number, fallbackUnit: string) => (v ?? fallback) * UNIT_SECONDS[unit ?? fallbackUnit];
  const flows = c.ExplicitAuthFlows ?? [];
  return {
    id: c.ClientId ?? "",
    name: c.ClientName ?? "",
    hasSecret: Boolean(c.ClientSecret),
    flows,
    oauthFlows: c.AllowedOAuthFlows ?? [],
    scopes: c.AllowedOAuthScopes ?? [],
    callbackUrls: c.CallbackURLs ?? [],
    accessSeconds: secs(c.AccessTokenValidity, units.AccessToken, 60, "minutes"),
    idSeconds: secs(c.IdTokenValidity, units.IdToken, 60, "minutes"),
    refreshSeconds: secs(c.RefreshTokenValidity, units.RefreshToken, 30, "days"),
    signIn: flows.includes("ALLOW_USER_PASSWORD_AUTH") ? "user" : flows.includes("ALLOW_ADMIN_USER_PASSWORD_AUTH") ? "admin" : null,
  };
}

type TStatement = { Effect?: string; Principal?: { Service?: string | string[] } | string; Action?: string | string[]; Condition?: Record<string, Record<string, string | string[]>> };

const asList = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const globMatch = (pattern: string, value: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`).test(value);

/** Whether a function's resource policy lets Cognito call it for this pool. */
export function cognitoMayInvoke(policy: string | undefined, poolArn: string): boolean {
  if (!policy) return false;
  let statements: TStatement[];
  try {
    statements = (JSON.parse(policy) as { Statement?: TStatement[] }).Statement ?? [];
  } catch {
    return false;
  }
  return statements.some((s) => {
    if (s.Effect !== "Allow") return false;
    const services = typeof s.Principal === "string" ? [s.Principal] : asList(s.Principal?.Service);
    if (!services.some((p) => p === "cognito-idp.amazonaws.com" || p === "*")) return false;
    if (!asList(s.Action).some((a) => a === "lambda:InvokeFunction" || a === "lambda:*" || a === "*")) return false;
    const sources = Object.entries(s.Condition ?? {})
      .filter(([op]) => /^Arn(Like|Equals)$|^String(Like|Equals)$/.test(op))
      .flatMap(([, kv]) => Object.entries(kv).filter(([k]) => k.toLowerCase() === "aws:sourcearn").flatMap(([, v]) => asList(v)));
    return !sources.length || sources.some((p) => globMatch(p, poolArn));
  });
}

async function triggersOf(config: Record<string, unknown> | undefined, poolArn: string): Promise<TTrigger[]> {
  const { lambda } = await getClients();
  const pairs: [string, string][] = [];
  for (const [name, value] of Object.entries(config ?? {})) {
    if (typeof value === "string" && name in TRIGGER_LABELS) pairs.push([name, value]);
  }
  const ptg = (config?.PreTokenGenerationConfig as { LambdaArn?: string } | undefined)?.LambdaArn;
  if (ptg && !pairs.some(([n]) => n === "PreTokenGeneration")) pairs.push(["PreTokenGeneration", ptg]);
  const order = Object.keys(TRIGGER_LABELS);
  pairs.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  return Promise.all(
    pairs.map(async ([name, arn]) => {
      const functionName = arn.split(":")[6] ?? arn;
      const exists = await lambda
        .send(new GetFunctionConfigurationCommand({ FunctionName: arn }))
        .then(() => true)
        .catch(() => false);
      const policy = exists
        ? await lambda
            .send(new GetPolicyCommand({ FunctionName: arn }))
            .then((r) => r.Policy)
            .catch((e) => {
              if (codeOf(e) === "ResourceNotFoundException") return undefined;
              throw e;
            })
        : undefined;
      return { name, label: TRIGGER_LABELS[name], functionArn: arn, functionName, exists, allowed: cognitoMayInvoke(policy, poolArn) };
    }),
  );
}

export async function getPool(id: string): Promise<TUserPool> {
  const { cognito: client, config } = await getClients();
  const { UserPool: p } = await cognito(() => client.send(new DescribeUserPoolCommand({ UserPoolId: id })));
  if (!p) throw new Error("DescribeUserPool returned no pool");
  const arn = p.Arn ?? `arn:aws:cognito-idp:${config.region}:000000000000:userpool/${id}`;
  const [clientList, groups, servers, triggers] = await Promise.all([
    cognito(() => client.send(new ListUserPoolClientsCommand({ UserPoolId: id, MaxResults: 60 }))),
    cognito(() => client.send(new ListGroupsCommand({ UserPoolId: id, Limit: 60 }))),
    cognito(() => client.send(new ListResourceServersCommand({ UserPoolId: id, MaxResults: 50 }))),
    triggersOf(p.LambdaConfig as Record<string, unknown> | undefined, arn),
  ]);
  const clients = await Promise.all(
    (clientList.UserPoolClients ?? []).map(async (c) => {
      const { UserPoolClient } = await cognito(() => client.send(new DescribeUserPoolClientCommand({ UserPoolId: id, ClientId: c.ClientId })), "CLIENT_NOT_FOUND");
      return clientOf(UserPoolClient ?? c);
    }),
  );
  const pp = p.Policies?.PasswordPolicy ?? {};
  const region = arn.split(":")[3] || config.region;
  return {
    id,
    name: p.Name ?? id,
    arn,
    created: iso(p.CreationDate),
    modified: iso(p.LastModifiedDate),
    issuer: `${config.endpoint}/${id}`,
    jwksUrl: `${config.endpoint}/${id}/.well-known/jwks.json`,
    awsIssuer: `https://cognito-idp.${region}.amazonaws.com/${id}`,
    usernameAttributes: p.UsernameAttributes ?? [],
    autoVerified: p.AutoVerifiedAttributes ?? [],
    adminCreateOnly: p.AdminCreateUserConfig?.AllowAdminCreateUserOnly ?? false,
    mfa: p.MfaConfiguration ?? "OFF",
    deletionProtection: p.DeletionProtection === "ACTIVE",
    estimatedUsers: p.EstimatedNumberOfUsers ?? 0,
    passwordPolicy: {
      minLength: pp.MinimumLength ?? 8,
      requireUppercase: pp.RequireUppercase ?? false,
      requireLowercase: pp.RequireLowercase ?? false,
      requireNumbers: pp.RequireNumbers ?? false,
      requireSymbols: pp.RequireSymbols ?? false,
      temporaryDays: pp.TemporaryPasswordValidityDays ?? 7,
    },
    customAttributes: (p.SchemaAttributes ?? [])
      .filter((a) => a.Name?.startsWith("custom:"))
      .map((a) => ({ name: a.Name ?? "", type: a.AttributeDataType ?? "String", mutable: a.Mutable ?? true })),
    clients: clients.sort((a, b) => a.name.localeCompare(b.name)),
    groups: (groups.Groups ?? [])
      .map((g) => ({ name: g.GroupName ?? "", description: g.Description ?? "", precedence: g.Precedence ?? null, roleArn: g.RoleArn ?? null, created: iso(g.CreationDate) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    triggers,
    domain: p.Domain ? { domain: p.Domain, tokenUrl: `${config.endpoint}/${p.Domain}/oauth2/token` } : null,
    resourceServers: (servers.ResourceServers ?? [])
      .map((s) => ({ identifier: s.Identifier ?? "", name: s.Name ?? "", scopes: (s.Scopes ?? []).map((x) => ({ name: x.ScopeName ?? "", description: x.ScopeDescription ?? "" })) }))
      .sort((a, b) => a.identifier.localeCompare(b.identifier)),
    tags: Object.entries(p.UserPoolTags ?? {})
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

const attr = (u: UserType, name: string) => u.Attributes?.find((a) => a.Name === name)?.Value ?? null;

/** Up to 60 users, with their groups. A filter matches the start of the username or the email. */
export async function listUsers(poolId: string, filter: string): Promise<{ users: TPoolUser[] }> {
  const { cognito: client } = await getClients();
  const safe = filter.replace(/["\\]/g, "");
  const filters = safe ? [`username ^= "${safe}"`, `email ^= "${safe}"`] : [undefined];
  const found = new Map<string, UserType>();
  for (const f of filters) {
    const out = await cognito(() => client.send(new ListUsersCommand({ UserPoolId: poolId, Limit: 60, Filter: f })));
    for (const u of out.Users ?? []) if (u.Username && found.size < 60) found.set(u.Username, u);
  }
  const users = await Promise.all(
    [...found.values()].map(async (u) => {
      const groups = await cognito(() => client.send(new AdminListGroupsForUserCommand({ UserPoolId: poolId, Username: u.Username, Limit: 60 })));
      return {
        username: u.Username ?? "",
        sub: attr(u, "sub"),
        email: attr(u, "email"),
        emailVerified: attr(u, "email_verified") === "true",
        status: u.UserStatus ?? "UNKNOWN",
        enabled: u.Enabled ?? true,
        groups: (groups.Groups ?? []).map((g) => g.GroupName ?? "").sort(),
        attributes: (u.Attributes ?? []).map((a) => ({ name: a.Name ?? "", value: a.Value ?? "" })).sort((a, b) => a.name.localeCompare(b.name)),
        created: iso(u.UserCreateDate),
        modified: iso(u.UserLastModifiedDate),
      };
    }),
  );
  users.sort((a, b) => (a.email ?? a.username).localeCompare(b.email ?? b.username));
  return { users };
}
