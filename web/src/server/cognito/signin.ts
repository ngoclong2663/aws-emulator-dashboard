import "server-only";

import { createHmac } from "node:crypto";

import {
  AdminInitiateAuthCommand,
  AdminRespondToAuthChallengeCommand,
  DescribeUserPoolClientCommand,
  InitiateAuthCommand,
  RespondToAuthChallengeCommand,
  type AuthenticationResultType,
  type ChallengeNameType,
} from "@aws-sdk/client-cognito-identity-provider";

import type { TSignInBody } from "@/features/cognito/schemas/cognito-schemas";
import type { TCheck, TSignInResult } from "@/features/cognito/types";
import { getClients } from "@/server/emulator/clients";

import { getPool } from "./pools";
import { check, codeOf, cognito, decodeJwt, durationWords, messageOf, signatureProblem } from "./shared";

type TStarted = { challenge?: ChallengeNameType | string; session?: string; tokens?: AuthenticationResultType };

const secretHash = (secret: string, username: string, clientId: string) => createHmac("sha256", secret).update(username + clientId).digest("base64");

const empty = (result: TSignInResult["result"], verdict: string, checks: TCheck[], flow: string | null, challenge: string | null = null): TSignInResult => ({
  result,
  verdict,
  checks,
  flow,
  challenge,
  idToken: null,
  accessToken: null,
  hasRefreshToken: false,
  expiresIn: null,
  id: null,
  access: null,
});

/** Why Cognito refused, in words, with what to do about it. */
function refusalOf(err: unknown, username: string, policy: string): { step: string; text: string; verdict: string } {
  const code = codeOf(err);
  const message = messageOf(err);
  if (code === "UserNotConfirmedException")
    return { step: "Confirmed", text: `${username} hasn't confirmed their sign-up ("${message}"). The emulator delivers no confirmation codes: confirm them on the Users tab (AdminConfirmSignUp), or auto-confirm with a pre sign-up trigger.`, verdict: `${username} isn't confirmed yet.` };
  if (code === "NotAuthorizedException" && /disabled/i.test(message)) return { step: "Enabled", text: `${username} is disabled ("${message}"): enable them on the Users tab.`, verdict: `${username} is disabled.` };
  if (code === "NotAuthorizedException" && /SECRET_HASH|secret hash/i.test(message)) return { step: "Client secret", text: `${message}. The console computes the hash from the client's secret; an app must send SECRET_HASH too.`, verdict: "The client secret's hash didn't match." };
  if (code === "NotAuthorizedException" && /attempts exceeded/i.test(message)) return { step: "Password", text: `${message}: Cognito locks the user out for a while after repeated wrong passwords.`, verdict: "Too many wrong passwords: the user is locked out for now." };
  if (code === "NotAuthorizedException") return { step: "Password", text: `Cognito refused the password ("${message}"). It says the same for a wrong username when the pool hides which users exist.`, verdict: "Wrong username or password." };
  if (code === "UserNotFoundException") return { step: "User", text: `No user ${username} in this pool ("${message}"). Usernames are case-sensitive unless the pool says otherwise; a pool that signs in with email takes the email address.`, verdict: `No user ${username} in this pool.` };
  if (code === "PasswordResetRequiredException") return { step: "Password", text: `${message}: an administrator reset the password; set a new one on the Users tab.`, verdict: "The password must be reset first." };
  if (code === "InvalidPasswordException") return { step: "New password", text: `The new password breaks the pool's policy ("${message}"). The policy: ${policy}.`, verdict: "The new password breaks the pool's policy." };
  if (code === "UserLambdaValidationException" || code === "UnexpectedLambdaException" || code === "InvalidLambdaResponseException") {
    const denied = /AccessDenied/i.test(message);
    return {
      step: "Trigger",
      text: denied
        ? `A trigger couldn't be called ("${message}"): the function's policy must let cognito-idp.amazonaws.com call it. Use "Allow Cognito to call it" on the Triggers tab.`
        : /Unrecognizable lambda output/i.test(message)
          ? `A trigger answered with something Cognito can't read ("${message}"): the function must return the event it was given, with its response part filled in.`
          : `A trigger refused or failed ("${message}"). Its log group says why.`,
      verdict: denied ? "Cognito may not call a trigger function." : "A trigger refused the sign-in.",
    };
  }
  if (code === "InvalidParameterException" && /flow not enabled/i.test(message)) return { step: "Client flows", text: `${message}: add ALLOW_USER_PASSWORD_AUTH or ALLOW_ADMIN_USER_PASSWORD_AUTH to the client's flows.`, verdict: "The client doesn't allow this flow." };
  return { step: "Cognito", text: `${code || "Error"}: ${message}`, verdict: `Cognito refused: ${message}` };
}

const policyText = (p: { minLength: number; requireUppercase: boolean; requireLowercase: boolean; requireNumbers: boolean; requireSymbols: boolean }) =>
  [`at least ${p.minLength} characters`, p.requireLowercase && "a lowercase letter", p.requireUppercase && "an uppercase letter", p.requireNumbers && "a number", p.requireSymbols && "a symbol"].filter(Boolean).join(", ");

/**
 * Signs a user in with the client's password flow, answering a new password challenge when given one.
 * Refusals are answers: 200 with the checks that explain them. Nothing here is stored or logged.
 */
export async function signIn(b: TSignInBody): Promise<TSignInResult> {
  const { cognito: client, ca } = await getClients();
  const pool = await getPool(b.poolId);
  const { UserPoolClient: c } = await cognito(() => client.send(new DescribeUserPoolClientCommand({ UserPoolId: b.poolId, ClientId: b.clientId })), "CLIENT_NOT_FOUND");
  const flows = c?.ExplicitAuthFlows ?? [];
  const policy = policyText(pool.passwordPolicy);
  const checks: TCheck[] = [];
  const admin = !flows.includes("ALLOW_USER_PASSWORD_AUTH") && flows.includes("ALLOW_ADMIN_USER_PASSWORD_AUTH");
  if (!admin && !flows.includes("ALLOW_USER_PASSWORD_AUTH")) {
    checks.push(check("Client flows", "fail", `${c?.ClientName ?? b.clientId} allows neither ALLOW_USER_PASSWORD_AUTH nor ALLOW_ADMIN_USER_PASSWORD_AUTH (it has ${flows.join(", ") || "none"}). Add one to its flows to sign in with a password.`));
    return empty("refused", "The client doesn't allow signing in with a password.", checks, null);
  }
  const flow = admin ? "AdminInitiateAuth with ADMIN_USER_PASSWORD_AUTH" : "InitiateAuth with USER_PASSWORD_AUTH";
  checks.push(check("Client flows", "pass", admin ? `${c?.ClientName} allows ADMIN_USER_PASSWORD_AUTH: the console signs in as an administrator would, with AdminInitiateAuth.` : `${c?.ClientName} allows USER_PASSWORD_AUTH: the console signs in as an app would, with InitiateAuth.`));
  const hash = c?.ClientSecret ? secretHash(c.ClientSecret, b.username, b.clientId) : undefined;
  if (hash) checks.push(check("Client secret", "info", "The client has a secret, so each call carries SECRET_HASH (an HMAC of the username and client ID with the secret). The secret stays on the console's server."));
  const params: Record<string, string> = { USERNAME: b.username, PASSWORD: b.password, ...(hash ? { SECRET_HASH: hash } : {}) };

  let started: TStarted;
  try {
    const out = admin
      ? await client.send(new AdminInitiateAuthCommand({ UserPoolId: b.poolId, ClientId: b.clientId, AuthFlow: "ADMIN_USER_PASSWORD_AUTH", AuthParameters: params }))
      : await client.send(new InitiateAuthCommand({ ClientId: b.clientId, AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: params }));
    started = { challenge: out.ChallengeName, session: out.Session, tokens: out.AuthenticationResult };
  } catch (err) {
    if (codeOf(err) === "ResourceNotFoundException") throw err;
    const r = refusalOf(err, b.username, policy);
    checks.push(check(r.step, "fail", r.text));
    return empty("refused", r.verdict, checks, flow);
  }

  if (started.challenge === "NEW_PASSWORD_REQUIRED") {
    checks.push(check("Password", "pass", "The temporary password is right."));
    if (!b.newPassword) {
      checks.push(check("New password", "info", `Cognito asks for a new password (NEW_PASSWORD_REQUIRED): the user was created with a temporary one. Enter a new password with ${policy}, and sign in again.`));
      return empty("challenge", `${b.username} must choose a new password before signing in.`, checks, flow, "NEW_PASSWORD_REQUIRED");
    }
    try {
      const responses: Record<string, string> = { USERNAME: b.username, NEW_PASSWORD: b.newPassword, ...(hash ? { SECRET_HASH: hash } : {}) };
      const out = admin
        ? await client.send(new AdminRespondToAuthChallengeCommand({ UserPoolId: b.poolId, ClientId: b.clientId, ChallengeName: "NEW_PASSWORD_REQUIRED", Session: started.session, ChallengeResponses: responses }))
        : await client.send(new RespondToAuthChallengeCommand({ ClientId: b.clientId, ChallengeName: "NEW_PASSWORD_REQUIRED", Session: started.session, ChallengeResponses: responses }));
      started = { challenge: out.ChallengeName, session: out.Session, tokens: out.AuthenticationResult };
      checks.push(check("New password", "pass", "Cognito accepted the new password (RespondToAuthChallenge): the user is now CONFIRMED, and the temporary password no longer works."));
    } catch (err) {
      const r = refusalOf(err, b.username, policy);
      checks.push(check(r.step, "fail", r.text));
      return empty("refused", r.verdict, checks, flow, "NEW_PASSWORD_REQUIRED");
    }
  }

  if (!started.tokens) {
    const name = started.challenge ?? "an unknown challenge";
    checks.push(check("Challenge", "info", `Cognito asks for ${name}, which the console doesn't answer (MFA and custom challenges aren't covered).`));
    return empty("challenge", `Cognito asks for ${name} before it gives tokens.`, checks, flow, started.challenge ?? null);
  }

  const t = started.tokens;
  if (!b.newPassword) checks.push(check("Password", "pass", "The password is right, and the user is confirmed and enabled."));
  const id = t.IdToken ? decodeJwt(t.IdToken) : null;
  const access = t.AccessToken ? decodeJwt(t.AccessToken) : null;
  const problem = t.IdToken ? await signatureProblem(t.IdToken, pool.jwksUrl, ca) : "No ID token";
  checks.push(
    problem
      ? check("Signature", "fail", `${problem}.`)
      : check("Signature", "pass", `The ID token is signed with RS256 by key ${(id?.header.kid as string) ?? "?"}, and verifies against the pool's keys at ${pool.jwksUrl}, as your API would check it.`),
  );
  const groups = (id?.claims["cognito:groups"] as string[] | undefined) ?? [];
  checks.push(check("Groups", "info", groups.length ? `cognito:groups lists ${groups.join(", ")} in both tokens: an API can allow or deny by group.` : "The user is in no group, so the tokens carry no cognito:groups claim."));
  checks.push(check("Issuer", "info", `iss is ${pool.issuer} on the emulator; on AWS it is ${pool.awsIssuer}. API Gateway's JWT authorizer on the emulator accepts the AWS form.`));
  const verdict = `Signed in as ${b.username}: Cognito returned an ID token, an access token${t.RefreshToken ? " and a refresh token" : ""}, valid for ${durationWords(t.ExpiresIn ?? 3600)}.`;
  return { result: "signed-in", verdict, checks, flow, challenge: null, idToken: t.IdToken ?? null, accessToken: t.AccessToken ?? null, hasRefreshToken: Boolean(t.RefreshToken), expiresIn: t.ExpiresIn ?? null, id, access };
}
