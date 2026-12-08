import "server-only";

import { Agent } from "node:https";

import { DescribeIdentityPoolCommand, GetCredentialsForIdentityCommand, GetIdCommand, GetIdentityPoolRolesCommand, ListIdentityPoolsCommand } from "@aws-sdk/client-cognito-identity";
import { GetPolicyCommand, GetPolicyVersionCommand, GetRoleCommand, GetRolePolicyCommand, ListAttachedRolePoliciesCommand, ListRolePoliciesCommand } from "@aws-sdk/client-iam";
import { GetCallerIdentityCommand, STSClient } from "@aws-sdk/client-sts";
import { NodeHttpHandler } from "@smithy/node-http-handler";

import type { TCredentialsBody } from "@/features/cognito/schemas/cognito-schemas";
import type { TCheck, TCredentialsResult, TIdentityPool, TIdentityPoolSummary, TIdentityRole } from "@/features/cognito/types";
import { prettyPolicy } from "@/features/iam/lib/policy-text";
import { getClients } from "@/server/emulator/clients";

import { check, codeOf, cognito, decodeJwt, iso, messageOf } from "./shared";

const SUB_VARIABLE = "${cognito-identity.amazonaws.com:sub}";

export async function listIdentityPools(): Promise<{ pools: TIdentityPoolSummary[] }> {
  const { identity } = await getClients();
  const pools: TIdentityPoolSummary[] = [];
  let token: string | undefined;
  do {
    const out = await cognito(() => identity.send(new ListIdentityPoolsCommand({ MaxResults: 60, NextToken: token })), "IDENTITY_POOL_NOT_FOUND");
    for (const p of out.IdentityPools ?? []) pools.push({ id: p.IdentityPoolId ?? "", name: p.IdentityPoolName ?? "" });
    token = out.NextToken;
  } while (token && pools.length < 600);
  pools.sort((a, b) => a.name.localeCompare(b.name));
  return { pools };
}

/** The trust policy a role needs so this identity pool can give credentials for it. */
export const trustTemplate = (poolId: string, kind: "authenticated" | "unauthenticated" = "authenticated") =>
  JSON.stringify(
    {
      Version: "2012-10-17",
      Statement: [
        {
          Effect: "Allow",
          Principal: { Federated: "cognito-identity.amazonaws.com" },
          Action: "sts:AssumeRoleWithWebIdentity",
          Condition: {
            StringEquals: { "cognito-identity.amazonaws.com:aud": poolId },
            "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": kind },
          },
        },
      ],
    },
    null,
    2,
  );

type TStatement = { Effect?: string; Principal?: { Federated?: string | string[] } | string; Action?: string | string[]; Condition?: Record<string, Record<string, string | string[]>> };
const asList = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/** The values a condition key takes in a statement, whatever the operator. */
const conditionValues = (s: TStatement, key: string) =>
  Object.values(s.Condition ?? {}).flatMap((kv) =>
    Object.entries(kv)
      .filter(([k]) => k.toLowerCase() === key)
      .flatMap(([, v]) => asList(v)),
  );

/** What the role's trust policy lets Cognito do, against what it needs for this pool. */
export function trustChecks(trust: string, poolId: string, kind: "authenticated" | "unauthenticated", roleName: string): TCheck[] {
  let statements: TStatement[] = [];
  try {
    statements = (JSON.parse(trust) as { Statement?: TStatement[] }).Statement ?? [];
  } catch {
    return [check("Trust", "fail", `The trust policy of ${roleName} isn't JSON.`)];
  }
  const fits = statements.filter(
    (s) =>
      s.Effect === "Allow" &&
      (typeof s.Principal === "string" ? s.Principal === "*" : asList(s.Principal?.Federated).includes("cognito-identity.amazonaws.com")) &&
      asList(s.Action).some((a) => a === "sts:AssumeRoleWithWebIdentity" || a === "sts:*" || a === "*"),
  );
  if (!fits.length)
    return [check("Trust", "fail", `The trust policy of ${roleName} doesn't let cognito-identity.amazonaws.com assume it with sts:AssumeRoleWithWebIdentity, so Cognito refuses: "Invalid identity pool configuration. Check assigned IAM roles for this pool."`)];
  const out: TCheck[] = [check("Trust", "pass", `${roleName} trusts cognito-identity.amazonaws.com with sts:AssumeRoleWithWebIdentity.`)];
  const auds = fits.flatMap((s) => conditionValues(s, "cognito-identity.amazonaws.com:aud"));
  if (!auds.length) out.push(check("Audience", "info", "The trust policy names no identity pool (cognito-identity.amazonaws.com:aud), so any identity pool could use the role. Name this one."));
  else if (auds.includes(poolId)) out.push(check("Audience", "pass", `The trust policy names this identity pool in cognito-identity.amazonaws.com:aud.`));
  else out.push(check("Audience", "fail", `The trust policy names ${auds.join(", ")} in cognito-identity.amazonaws.com:aud, not this identity pool (${poolId}), so Cognito refuses: "Invalid identity pool configuration."`));
  const amrs = fits.flatMap((s) => conditionValues(s, "cognito-identity.amazonaws.com:amr"));
  if (amrs.length && !amrs.includes(kind)) out.push(check("Sign-in type", "fail", `The trust policy allows amr ${amrs.join(", ")}, but this is the ${kind} role.`));
  return out;
}

/** Inline and attached policies of the role that use ${cognito-identity.amazonaws.com:sub}. */
async function subVariableIn(roleName: string): Promise<string[]> {
  const { iam } = await getClients();
  const found: string[] = [];
  const inline = await iam.send(new ListRolePoliciesCommand({ RoleName: roleName }));
  for (const name of inline.PolicyNames ?? []) {
    const p = await iam.send(new GetRolePolicyCommand({ RoleName: roleName, PolicyName: name }));
    if (prettyPolicy(p.PolicyDocument ?? "").includes(SUB_VARIABLE)) found.push(name);
  }
  const attached = await iam.send(new ListAttachedRolePoliciesCommand({ RoleName: roleName }));
  for (const a of attached.AttachedPolicies ?? []) {
    if (!a.PolicyArn || a.PolicyArn.startsWith("arn:aws:iam::aws:policy/")) continue;
    const meta = await iam.send(new GetPolicyCommand({ PolicyArn: a.PolicyArn }));
    const v = await iam.send(new GetPolicyVersionCommand({ PolicyArn: a.PolicyArn, VersionId: meta.Policy?.DefaultVersionId }));
    if (prettyPolicy(v.PolicyVersion?.Document ?? "").includes(SUB_VARIABLE)) found.push(a.PolicyName ?? a.PolicyArn);
  }
  return found;
}

async function roleOf(arn: string | undefined, poolId: string, kind: "authenticated" | "unauthenticated"): Promise<TIdentityRole | null> {
  if (!arn) return null;
  const { iam } = await getClients();
  const name = arn.split("/").pop() ?? arn;
  const role = await iam.send(new GetRoleCommand({ RoleName: name })).catch((e) => {
    if (codeOf(e) === "NoSuchEntityException" || codeOf(e) === "NoSuchEntity") return null;
    throw e;
  });
  if (!role?.Role) return { arn, name, exists: false, checks: [check("Role", "fail", `The role ${name} doesn't exist, so Cognito can't give credentials for it.`)], trust: null, subVariable: [] };
  const trust = prettyPolicy(role.Role.AssumeRolePolicyDocument ?? "");
  return { arn, name, exists: true, checks: trustChecks(trust, poolId, kind, name), trust, subVariable: await subVariableIn(name) };
}

/** "us-east-1_AbC" from "cognito-idp.us-east-1.amazonaws.com/us-east-1_AbC". */
const poolOfProvider = (provider: string) => provider.split("/").pop() ?? provider;

export async function getIdentityPool(id: string): Promise<TIdentityPool> {
  const { identity } = await getClients();
  const p = await cognito(() => identity.send(new DescribeIdentityPoolCommand({ IdentityPoolId: id })), "IDENTITY_POOL_NOT_FOUND");
  const roles = await cognito(() => identity.send(new GetIdentityPoolRolesCommand({ IdentityPoolId: id })), "IDENTITY_POOL_NOT_FOUND");
  const [authenticated, unauthenticated] = await Promise.all([roleOf(roles.Roles?.authenticated, id, "authenticated"), roleOf(roles.Roles?.unauthenticated, id, "unauthenticated")]);
  return {
    id,
    name: p.IdentityPoolName ?? id,
    allowUnauthenticated: p.AllowUnauthenticatedIdentities ?? false,
    classicFlow: p.AllowClassicFlow ?? false,
    providers: (p.CognitoIdentityProviders ?? []).map((x) => ({ providerName: x.ProviderName ?? "", poolId: poolOfProvider(x.ProviderName ?? ""), clientId: x.ClientId ?? "" })),
    authenticated,
    unauthenticated,
    trustTemplate: trustTemplate(id),
    tags: Object.entries(p.IdentityPoolTags ?? {})
      .map(([key, value]) => ({ key, value }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

const refused = (verdict: string, checks: TCheck[], extra: Partial<TCredentialsResult> = {}): TCredentialsResult => ({
  result: "refused",
  verdict,
  checks,
  identityId: null,
  roleArn: null,
  callerArn: null,
  accessKeyId: null,
  expiration: null,
  ...extra,
});

/**
 * Trades a user pool ID token for AWS credentials, as an app would (GetId, then GetCredentialsForIdentity),
 * and asks STS who they are. Only the access key ID comes back: the secret key and session token stay here.
 */
export async function getCredentials(b: TCredentialsBody): Promise<TCredentialsResult> {
  const { identity, config, ca } = await getClients();
  const pool = await getIdentityPool(b.identityPoolId);
  const checks: TCheck[] = [];
  const token = decodeJwt(b.idToken);
  if (!token) return refused("The token isn't a JWT.", [check("Token", "fail", "The token can't be decoded: sign in on the user pool's page and use its ID token.")]);
  const claims = token.claims as { iss?: string; aud?: string; token_use?: string; exp?: number; email?: string; "cognito:username"?: string };
  if (claims.token_use === "access") return refused("This is an access token: identity pools take the ID token.", [check("Token", "fail", "The token is an access token (token_use access). GetId takes the ID token, whose aud is the app client.")]);
  const userPoolId = (claims.iss ?? "").split("/").pop() ?? "";
  const region = userPoolId.split("_")[0] || config.region;
  const providerName = `cognito-idp.${region}.amazonaws.com/${userPoolId}`;
  const expired = typeof claims.exp === "number" && claims.exp * 1000 < Date.now();
  checks.push(
    expired
      ? check("Token", "fail", `The ID token expired at ${new Date((claims.exp ?? 0) * 1000).toISOString()}: sign in again.`)
      : check("Token", "pass", `An ID token for ${claims.email ?? claims["cognito:username"] ?? "a user"} of user pool ${userPoolId}, for app client ${claims.aud ?? "?"}.`),
  );
  const provider = pool.providers.find((p) => p.poolId === userPoolId);
  if (!provider) checks.push(check("Provider", "fail", `The identity pool doesn't list user pool ${userPoolId} as a provider${pool.providers.length ? ` (it lists ${pool.providers.map((p) => p.poolId).join(", ")})` : ""}: add it with the app client.`));
  else if (provider.clientId && provider.clientId !== claims.aud)
    checks.push(check("Provider", "info", `The identity pool lists user pool ${userPoolId} with app client ${provider.clientId}, but the token is for ${claims.aud}. AWS refuses this ("Incorrect token audience"); the emulator doesn't check it.`));
  else checks.push(check("Provider", "pass", `The identity pool lists user pool ${userPoolId} with this app client.`));

  const logins = { [providerName]: b.idToken };
  let identityId: string;
  try {
    identityId = (await identity.send(new GetIdCommand({ IdentityPoolId: b.identityPoolId, Logins: logins }))).IdentityId ?? "";
    checks.push(check("Identity", "pass", `GetId gave identity ${identityId}: the same user always gets the same one.`));
  } catch (err) {
    checks.push(check("Identity", "fail", `GetId refused: ${codeOf(err)} "${messageOf(err)}".`));
    return refused(provider ? `Cognito refused the token: ${messageOf(err)}` : "The identity pool doesn't trust this user pool.", checks);
  }

  const role = pool.authenticated;
  if (!role) {
    checks.push(check("Role", "fail", "The identity pool has no authenticated role: Cognito has nothing to give credentials for. Set one."));
  } else {
    checks.push(check("Role", role.exists ? "pass" : "fail", role.exists ? `Signed-in users get the authenticated role, ${role.name}.` : `The authenticated role ${role.name} doesn't exist.`));
    if (role.exists) checks.push(...role.checks.filter((c) => c.result !== "pass" || c.step === "Audience"));
  }

  let creds: { AccessKeyId?: string; SecretKey?: string; SessionToken?: string; Expiration?: Date };
  try {
    creds = (await identity.send(new GetCredentialsForIdentityCommand({ IdentityId: identityId, Logins: logins }))).Credentials ?? {};
  } catch (err) {
    checks.push(check("Credentials", "fail", `GetCredentialsForIdentity refused: ${codeOf(err)} "${messageOf(err)}".`));
    const why = !role ? "The identity pool has no authenticated role." : role.checks.find((c) => c.result === "fail")?.text.split(", so")[0] ?? messageOf(err);
    return refused(`No credentials: ${why.charAt(0).toLowerCase()}${why.slice(1).replace(/\.$/, "")}.`, checks, { identityId });
  }

  // Who are these credentials? A client for this call only, never kept.
  const sts = new STSClient({
    region: config.region,
    endpoint: config.endpoint,
    credentials: { accessKeyId: creds.AccessKeyId ?? "", secretAccessKey: creds.SecretKey ?? "", sessionToken: creds.SessionToken },
    requestHandler: new NodeHttpHandler({ httpsAgent: new Agent({ ca }), connectionTimeout: 2_000, requestTimeout: 10_000 }),
    maxAttempts: 1,
  });
  let callerArn: string | null = null;
  try {
    callerArn = (await sts.send(new GetCallerIdentityCommand({}))).Arn ?? null;
    checks.push(check("Caller", "pass", `STS says the credentials are ${callerArn}: the role's policies decide what they may do.`));
  } catch (err) {
    checks.push(check("Caller", "info", `GetCallerIdentity with the credentials failed: ${messageOf(err)}.`));
  } finally {
    sts.destroy();
  }
  if (role?.subVariable.length)
    checks.push(
      check(
        "Policy variable",
        "info",
        `${role.subVariable.join(", ")} use${role.subVariable.length === 1 ? "s" : ""} ${SUB_VARIABLE}, which the emulator doesn't replace: statements with it match nothing here. On AWS it becomes the identity ID (${identityId}).`,
      ),
    );
  const expiration = iso(creds.Expiration);
  return {
    result: "granted",
    verdict: `Cognito gave temporary credentials for the role ${role?.name ?? "?"}.`,
    checks,
    identityId,
    roleArn: role?.arn ?? null,
    callerArn,
    accessKeyId: creds.AccessKeyId ?? null,
    expiration,
  };
}
