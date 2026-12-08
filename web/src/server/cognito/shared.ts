import "server-only";

import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { request as httpsRequest } from "node:https";

import type { TCheck, TDecodedToken } from "@/features/cognito/types";
import { ApiError } from "@/server/http/api-error";

export const codeOf = (err: unknown) => (err as { name?: string } | null)?.name ?? "";
export const messageOf = (err: unknown) => ((err as { message?: string } | null)?.message ?? "").split("\n")[0].trim();

export const iso = (d: Date | undefined | null) => (d ? d.toISOString() : null);
export const check = (step: string, result: TCheck["result"], text: string): TCheck => ({ step, result, text });

/** Cognito's errors, as the console's. `missing` names what a ResourceNotFoundException means here. */
export async function cognito<T>(work: () => Promise<T>, missing: "POOL_NOT_FOUND" | "CLIENT_NOT_FOUND" | "GROUP_NOT_FOUND" | "IDENTITY_POOL_NOT_FOUND" = "POOL_NOT_FOUND"): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const code = codeOf(err);
    const message = messageOf(err) || "Cognito refused the request";
    if (code === "ResourceNotFoundException") {
      // The message says which: "User pool … does not exist.", "User pool client does not exist.", "Group not found.", "IdentityPool '…' not found."
      if (/^User pool client/.test(message)) throw new ApiError(404, "CLIENT_NOT_FOUND", "The app client does not exist");
      if (/^User pool /.test(message)) throw new ApiError(404, "POOL_NOT_FOUND", "The user pool does not exist");
      if (/^Group/.test(message)) throw new ApiError(404, "GROUP_NOT_FOUND", "The group does not exist");
      if (/^IdentityPool/.test(message)) throw new ApiError(404, "IDENTITY_POOL_NOT_FOUND", "The identity pool does not exist");
      throw new ApiError(404, missing, message);
    }
    if (code === "UserNotFoundException") throw new ApiError(404, "USER_NOT_FOUND", "The user does not exist");
    if (code === "UsernameExistsException" || code === "AliasExistsException") throw new ApiError(409, "USER_EXISTS", message);
    if (code === "GroupExistsException") throw new ApiError(409, "GROUP_EXISTS", "A group with this name already exists");
    if (code === "InvalidPasswordException") throw new ApiError(400, "PASSWORD_POLICY", message);
    if (/^(InvalidParameterException|InvalidParameterCombinationException|LimitExceededException|NotAuthorizedException|InvalidOAuthFlowException|ScopeDoesNotExistException|ConcurrentModificationException|TooManyRequestsException|InvalidLambdaResponseException|UnsupportedUserStateException|UserLambdaValidationException|UnexpectedLambdaException|ResourceConflictException|InvalidUserPoolConfigurationException|ValidationException|ResourceInUseException)$/.test(code))
      throw new ApiError(400, "AWS_VALIDATION_ERROR", message);
    throw err;
  }
}

const b64 = (part: string) => Buffer.from(part.replace(/-/g, "+").replace(/_/g, "/"), "base64");

/** A JWT's header and claims, without checking its signature. */
export function decodeJwt(token: string): TDecodedToken | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    return { header: JSON.parse(b64(parts[0]).toString("utf8")), claims: JSON.parse(b64(parts[1]).toString("utf8")) };
  } catch {
    return null;
  }
}

/** GET a JSON document from the emulator, trusting its certificate. */
export function getJson(url: string, ca: Buffer): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method: "GET", ca, timeout: 10_000 }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        try {
          if ((res.statusCode ?? 0) >= 400) throw new Error(`HTTP ${res.statusCode}`);
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", reject);
    req.end();
  });
}

/**
 * Checks a token's RS256 signature against the pool's published keys, as an API would.
 * Returns null when it verifies, else why not.
 */
export async function signatureProblem(token: string, jwksUrl: string, ca: Buffer): Promise<string | null> {
  const decoded = decodeJwt(token);
  if (!decoded) return "The token isn't a JWT";
  const { kid, alg } = decoded.header as { kid?: string; alg?: string };
  if (alg !== "RS256") return `The token is signed with ${alg ?? "no algorithm"}, not RS256`;
  let jwks: { keys?: (JsonWebKey & { kid?: string })[] };
  try {
    jwks = (await getJson(jwksUrl, ca)) as typeof jwks;
  } catch (e) {
    return `The pool's keys couldn't be read: ${(e as Error).message}`;
  }
  const jwk = jwks.keys?.find((k) => k.kid === kid);
  if (!jwk) return `No key with kid ${kid ?? "(none)"} at ${jwksUrl}`;
  const [h, p, s] = token.split(".");
  const ok = verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: "jwk" }), b64(s));
  return ok ? null : "The signature doesn't match the pool's key";
}

/** "14 days", "60 minutes", "1 hour". */
export function durationWords(seconds: number): string {
  const unit = (n: number, w: string) => `${n.toLocaleString("en-US")} ${w}${n === 1 ? "" : "s"}`;
  if (seconds % 86_400 === 0) return unit(seconds / 86_400, "day");
  if (seconds % 3600 === 0) return unit(seconds / 3600, "hour");
  if (seconds % 60 === 0) return unit(seconds / 60, "minute");
  return unit(seconds, "second");
}
