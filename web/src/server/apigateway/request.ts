import "server-only";

import { request as httpsRequest } from "node:https";

import { GetApiKeysCommand, GetUsageCommand } from "@aws-sdk/client-api-gateway";
import { FilterLogEventsCommand } from "@aws-sdk/client-cloudwatch-logs";
import { GetFunctionConfigurationCommand, GetPolicyCommand } from "@aws-sdk/client-lambda";

import type { z } from "zod";

import type { requestSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import type { TCheck, THttpApi, TRequestResult, TRestApi, TRestMethod } from "@/features/apigateway/types";
import { getClients } from "@/server/emulator/clients";

import { getHttpApi, getRestApi, stageUrl } from "./apis";
import { ACCOUNT_THROTTLE, bestMatch, claimsOf, executeArn, functionOfUri, isEmulatorUrl, permissionFor, policyDenies, routeArnPart, sameIssuer, splitRouteKey, type TClaims } from "./rules";

type TBody = z.output<typeof requestSchema>;
type TReply = { status: number; headers: { name: string; value: string }[]; body: string; truncated: boolean; ms: number };

const MAX_BODY = 32_768;

function send(url: string, b: TBody, ca: Buffer): Promise<TReply> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    for (const h of b.headers) headers[h.name] = h.value;
    const req = httpsRequest(url, { method: b.method, headers, ca, timeout: 30_000 }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        if (size < MAX_BODY) chunks.push(c);
        size += c.length;
      });
      res.on("end", () => {
        const all = Buffer.concat(chunks).toString("utf8");
        const out: { name: string; value: string }[] = [];
        for (let i = 0; i < res.rawHeaders.length; i += 2) out.push({ name: res.rawHeaders[i].toLowerCase(), value: res.rawHeaders[i + 1] });
        resolve({ status: res.statusCode ?? 0, headers: out, body: all.slice(0, MAX_BODY), truncated: size > MAX_BODY, ms: Date.now() - started });
      });
    });
    req.on("timeout", () => req.destroy(new Error("The API took more than 30 seconds to answer")));
    req.on("error", reject);
    if (b.body && !["GET", "HEAD"].includes(b.method)) req.write(b.body);
    req.end();
  });
}

const header = (b: TBody, name: string) => b.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? null;

/** The value an identity source names ($request.header.X or $request.querystring.x), or null. */
function identityValue(b: TBody, source: string): string | null {
  const h = /^\$request\.header\.(.+)$/.exec(source) ?? /^method\.request\.header\.(.+)$/.exec(source);
  if (h) return header(b, h[1]);
  const q = /^\$request\.querystring\.(.+)$/.exec(source) ?? /^method\.request\.querystring\.(.+)$/.exec(source);
  if (q) return new URLSearchParams(b.query).get(q[1]);
  return null;
}

const num = (n: number) => n.toLocaleString("en-US");
const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;

async function policyOf(name: string): Promise<{ exists: boolean; policy: string | undefined }> {
  const { lambda } = await getClients();
  try {
    await lambda.send(new GetFunctionConfigurationCommand({ FunctionName: name }));
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "ResourceNotFoundException") return { exists: false, policy: undefined };
    throw err;
  }
  try {
    return { exists: true, policy: (await lambda.send(new GetPolicyCommand({ FunctionName: name }))).Policy };
  } catch (err) {
    if ((err as { name?: string } | null)?.name === "ResourceNotFoundException") return { exists: true, policy: undefined };
    throw err;
  }
}

/** The function's log lines written since the call started: its error, for a 500. */
async function logSince(name: string, since: number): Promise<string[]> {
  const { logs } = await getClients();
  let lines: string[] = [];
  // The error lines can land a moment after the call's END and REPORT lines.
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const out = await logs.send(new FilterLogEventsCommand({ logGroupName: `/aws/lambda/${name}`, startTime: since - 1_000, limit: 100 }));
      lines = (out.events ?? []).map((e) => (e.message ?? "").trimEnd()).filter(Boolean);
    } catch {
      return [];
    }
    if (lines.some((l) => /error|exception|traceback/i.test(l))) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return lines.slice(-20);
}

/** Checks a Lambda function behind a call: it exists, and its policy lets API Gateway call it for `sources`. */
async function lambdaCheck(step: string, fn: { name: string; arn: string }, region: string, apiId: string, sources: string[], status: number): Promise<TCheck> {
  const { exists, policy } = await policyOf(fn.name);
  if (!exists) return { step, result: "fail", text: `The function ${fn.name} doesn't exist, so API Gateway can't call it: it answers 500 Internal Server Error.` };
  const account = fn.arn.split(":")[4] || "000000000000";
  const arns = sources.map((s) => executeArn(region, account, apiId, s));
  const sid = permissionFor(policy, arns);
  if (!sid) return { step, result: "fail", text: `The function ${fn.name} has no permission that lets apigateway.amazonaws.com call it for ${arns[0]}, so API Gateway answers 500 Internal Server Error. Allow API Gateway to call it.` };
  return { step, result: status === 500 ? "info" : "pass", text: `The function ${fn.name} lets API Gateway call it (${statements([sid])}).` };
}

/**
 * An authorizer function's permission. The emulator calls it even without one (measured);
 * AWS answers 500. Null when the permission is there.
 */
async function authorizerAccess(fn: { name: string; arn: string }, region: string, apiId: string, authorizerId: string, status: number): Promise<TCheck | null> {
  const c = await lambdaCheck("Authorizer", fn, region, apiId, [`authorizers/${authorizerId}`], status);
  if (c.result !== "fail") return null;
  if (/doesn't exist/.test(c.text)) return c;
  return { step: "Authorizer", result: "info", text: `The authorizer function ${fn.name} has no permission that lets apigateway.amazonaws.com call it. AWS answers 500 Internal Server Error; the emulator calls the function anyway. Allow API Gateway to call it.` };
}

function jwtChecks(claims: TClaims | null, issuer: string | null, audience: string[], scopes: string[], what: string): TCheck[] {
  const step = "Authorizer";
  if (!claims) return [{ step, result: "fail", text: `The ${what} isn't a JWT (three parts separated by dots), so API Gateway answers 401 Unauthorized.` }];
  const out: TCheck[] = [];
  const iss = typeof claims.iss === "string" ? claims.iss : "";
  if (issuer && !sameIssuer(issuer, iss)) out.push({ step, result: "fail", text: `The token's issuer ${iss || "(none)"} isn't ${issuer}: 401 Unauthorized.` });
  const aud = [...(Array.isArray(claims.aud) ? claims.aud : [claims.aud]), claims.client_id].filter((v): v is string => typeof v === "string");
  if (audience.length && !aud.some((a) => audience.includes(a))) out.push({ step, result: "fail", text: `The token's audience (aud or client_id: ${aud.join(", ") || "none"}) isn't one of ${audience.join(", ")}: 401 Unauthorized.` });
  const exp = typeof claims.exp === "number" ? claims.exp : Number(claims.exp);
  if (Number.isFinite(exp) && exp * 1000 < Date.now()) out.push({ step, result: "fail", text: `The token expired at ${new Date(exp * 1000).toISOString()}: 401 Unauthorized.` });
  if (scopes.length) {
    const has = (typeof claims.scope === "string" ? claims.scope : "").split(" ").filter(Boolean);
    if (!scopes.some((s) => has.includes(s))) out.push({ step, result: "fail", text: `The route needs one of the scopes ${scopes.join(", ")}, and the token has ${has.length ? has.join(", ") : "none"}: 403 Forbidden.` });
  }
  if (!out.length) out.push({ step, result: "pass", text: `The token's issuer, audience${scopes.length ? ", scopes" : ""} and expiry are what the authorizer expects.` });
  out.push({ step, result: "info", text: "The emulator doesn't check a token's signature: a forged token with the right claims passes here, and would get 401 on AWS." });
  return out;
}

/** The failed check that explains the status: the one naming it, else the first. */
function verdictOf(status: number, checks: TCheck[], fallback: string): string {
  const fails = checks.filter((c) => c.result === "fail");
  const fail = fails.find((c) => c.text.includes(`${status} `) || c.text.includes(`${status}:`) || c.text.endsWith(`${status}.`)) ?? fails[0];
  if (fail) return `${status}: ${fail.text}`;
  return `${status}: ${fallback}`;
}

function successText(status: number, integration: string): string {
  if (status === 429) return "the call was throttled: more calls came in than the limit allows (see Throttling).";
  if (status === 307) return "the emulator sent the caller to the integration's URL instead of fetching it.";
  if (status >= 500) return integration === "lambda" ? "every check passed, so the error comes from the function: it raised one, or its answer wasn't valid for API Gateway." : "every check passed, so the error comes from the integration.";
  if (status >= 400) return integration === "lambda" ? "every check passed, so the function itself answered with this status." : "the integration answered with this status.";
  return integration === "mock" ? "every check passed, and API Gateway answered from the mapping template." : integration === "lambda" ? "every check passed, and the function answered." : "every check passed, and the integration answered.";
}

async function explainHttp(api: THttpApi, b: TBody, reply: TReply, started: number, region: string, endpoint: string): Promise<Pick<TRequestResult, "matched" | "checks" | "verdict" | "log">> {
  const checks: TCheck[] = [];
  const stage = api.stages.find((s) => s.name === b.stage);
  if (!stage) {
    checks.push({ step: "Stage", result: "fail", text: `The API has no stage named ${b.stage}${api.stages.length ? ` (it has ${api.stages.map((s) => s.name).join(", ")})` : ""}: nothing serves this URL.` });
    return { matched: null, checks, verdict: verdictOf(reply.status, checks, ""), log: [] };
  }
  if (!stage.autoDeploy && !stage.deploymentId) {
    checks.push({ step: "Stage", result: "fail", text: `The stage ${b.stage} has no deployment yet, so it serves nothing: 404 Not Found. Deploy the API to it.` });
    return { matched: null, checks, verdict: verdictOf(reply.status, checks, ""), log: [] };
  }
  checks.push({ step: "Stage", result: "pass", text: stage.autoDeploy ? `The stage ${b.stage} deploys every change at once (auto deploy).` : `The stage ${b.stage} serves its deployment ${stage.deploymentId}.` });
  if (!stage.autoDeploy) checks.push({ step: "Stage", result: "info", text: "The emulator serves the API's current routes on this stage, even ones added after its deployment. AWS serves only what the deployment holds, until you deploy again." });

  const origin = header(b, "origin");
  if (b.method === "OPTIONS" && origin && header(b, "access-control-request-method") && api.cors) {
    const allowed = api.cors.allowOrigins.includes("*") || api.cors.allowOrigins.includes(origin);
    checks.push({
      step: "CORS",
      result: allowed ? "pass" : "fail",
      text: allowed ? `A preflight from ${origin}: API Gateway answers it itself from the API's CORS settings, without calling a route.` : `A preflight from ${origin}, which the API's CORS settings don't allow: the answer has no access-control-allow-origin, so the browser blocks the call.`,
    });
    return { matched: "CORS preflight", checks, verdict: verdictOf(reply.status, checks, "API Gateway answered the preflight from the API's CORS settings."), log: [] };
  }

  const path = b.path || "/";
  const templates = api.routes.flatMap((r) => {
    const t = splitRouteKey(r.key);
    return t ? [{ ...t, route: r }] : [];
  });
  const hit = bestMatch(templates, b.method, path);
  const route = hit?.route ?? api.routes.find((r) => r.key === "$default") ?? null;
  if (!route) {
    checks.push({ step: "Route", result: "fail", text: `No route matches ${b.method} ${path}, and the API has no $default route: 404 Not Found.` });
    return { matched: null, checks, verdict: verdictOf(reply.status, checks, ""), log: [] };
  }
  checks.push({
    step: "Route",
    result: "pass",
    text: hit
      ? `${b.method} ${path} matches the route ${route.key}${hit.method === "ANY" ? " (ANY takes every method)" : ""}${/\{[^}]+\+\}/.test(hit.path) ? ": a greedy path variable takes the rest of the path" : ""}. API Gateway picks the most specific route.`
      : `No route matches ${b.method} ${path}, so the $default route takes it.`,
  });

  let authorizerFailed = false;
  if (route.authorizationType === "NONE") checks.push({ step: "Authorizer", result: "pass", text: "The route has no authorizer: anyone may call it." });
  else if (route.authorizationType === "AWS_IAM") checks.push({ step: "Authorizer", result: "info", text: "The route needs a request signed with AWS credentials (SigV4). The console doesn't sign requests." });
  else {
    const a = api.authorizers.find((x) => x.id === route.authorizerId);
    if (!a) checks.push({ step: "Authorizer", result: "fail", text: `The route names an authorizer (${route.authorizerId ?? "none"}) that doesn't exist.` });
    else {
      const missing = a.identitySource.filter((s) => identityValue(b, s) === null);
      if (missing.length) {
        checks.push({ step: "Authorizer", result: "fail", text: `The authorizer ${a.name} reads ${a.identitySource.join(", ")}, and the request has no ${missing.join(", ")}: 401 Unauthorized.` });
      } else if (a.type === "JWT") {
        checks.push(...jwtChecks(claimsOf(identityValue(b, a.identitySource[0]) ?? ""), a.issuer, a.audience, route.scopes, "token"));
      } else {
        const fn = a.functionName ? { name: a.functionName, arn: api.functions.find((f) => f.name === a.functionName)?.arn ?? "" } : null;
        if (fn) {
          const c = await authorizerAccess(fn, region, api.id, a.id, reply.status);
          if (c) checks.push(c);
          if (reply.status === 403) checks.push({ step: "Authorizer", result: "fail", text: `The authorizer function ${fn.name} said no${a.simpleResponses ? " (isAuthorized: false)" : ""}: 403 Forbidden.` });
          else if (!c || c.result !== "fail") checks.push({ step: "Authorizer", result: "pass", text: `The authorizer function ${fn.name} allowed the call.` });
        }
      }
      authorizerFailed = checks.some((c) => c.step === "Authorizer" && c.result === "fail");
    }
  }

  // The emulator runs the authorizer first, then throttling (measured: 401 before 429).
  const own = stage.routeSettings.find((s) => s.routeKey === route.key);
  const limit = own ?? stage.throttle;
  const where = own ? `the route's own setting on ${b.stage}` : stage.throttle ? `the stage ${b.stage}'s default` : "the account's default";
  const { rate, burst } = limit ?? ACCOUNT_THROTTLE;
  if (rate === 0 || burst === 0) checks.push({ step: "Throttling", result: "fail", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}, so every call gets 429 Too Many Requests.` });
  else if (reply.status === 429) checks.push({ step: "Throttling", result: "fail", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}, and this call went over it: 429 Too Many Requests.` });
  else checks.push({ step: "Throttling", result: "pass", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}.` });

  let integration = "";
  let log: string[] = [];
  const target = api.integrations.find((i) => i.id === route.integrationId);
  if (!target) checks.push({ step: "Integration", result: "fail", text: "The route has no integration, so there is nothing to call: 404 Not Found." });
  else if (!authorizerFailed) {
    if (target.type === "AWS_PROXY" && target.functionName) {
      integration = "lambda";
      const fn = functionOfUri(target.uri);
      if (fn) {
        const c = await lambdaCheck("Integration", fn, region, api.id, [`${b.stage}/${routeArnPart(route.key)}`], reply.status);
        checks.push(c.result === "pass" || c.result === "info" ? { ...c, result: "pass", text: `Lambda proxy, payload ${target.payloadVersion ?? "2.0"}. ${c.text}` } : c);
        if (reply.status >= 500 && c.result !== "fail") log = await logSince(fn.name, started);
      }
    } else if (target.type === "HTTP_PROXY" && target.uri) {
      integration = "http";
      if (isEmulatorUrl(target.uri, endpoint)) checks.push({ step: "Integration", result: "pass", text: `HTTP proxy to ${target.uri}, on the emulator itself: it fetches it and passes the answer on.` });
      else checks.push({ step: "Integration", result: "info", text: `HTTP proxy to ${target.uri}. The emulator doesn't fetch an outside URL: it answers 307 and sends the caller there. AWS fetches it and passes the answer on.` });
    } else checks.push({ step: "Integration", result: "info", text: `A ${target.type} integration: the console doesn't explain it further.` });
  }

  if (log.length) checks.push({ step: "Function", result: "info", text: "The function's log since the call is below: it says why it failed." });
  const allowedOrigin = origin && api.cors && (api.cors.allowOrigins.includes("*") || api.cors.allowOrigins.includes(origin));
  if (origin && api.cors) checks.push({ step: "CORS", result: allowedOrigin ? "pass" : "info", text: allowedOrigin ? `The origin ${origin} is allowed: the answer carries access-control-allow-origin.` : `The origin ${origin} isn't in the API's CORS settings: the answer has no access-control-allow-origin, so a browser wouldn't let the page read it.` });
  return { matched: route.key, checks, verdict: verdictOf(reply.status, checks, successText(reply.status, integration)), log };
}

/** How the checks name policy statements: by Sid, or as one without a Sid. */
const statements = (sids: string[]) => sids.map((s) => (s === "(no Sid)" ? "a statement without a Sid" : `statement ${s}`)).join(", ");

async function keyChecks(api: TRestApi, b: TBody, status: number): Promise<TCheck[]> {
  const step = "API key";
  const value = header(b, "x-api-key");
  if (!value) return [{ step, result: "fail", text: "The method needs an API key, and the request has no x-api-key header: 403 Forbidden." }];
  const { restapi } = await getClients();
  const keys = (await restapi.send(new GetApiKeysCommand({ includeValues: true, limit: 500 }))).items ?? [];
  const key = keys.find((k) => k.value === value);
  if (!key) return [{ step, result: "fail", text: "No API key has this value: 403 Forbidden." }];
  if (!key.enabled) return [{ step, result: "fail", text: `The key ${key.name} is disabled: 403 Forbidden.` }];
  const plan = api.plans.find((p) => p.stages.includes(b.stage) && p.keys.some((k) => k.id === key.id));
  if (!plan) return [{ step, result: "fail", text: `The key ${key.name} isn't in a usage plan for the stage ${b.stage}: 403 Forbidden. Add it to one.` }];
  const out: TCheck[] = [{ step, result: "pass", text: `The key ${key.name} is in the usage plan ${plan.name}.` }];
  if (plan.quota) {
    const today = new Date().toISOString().slice(0, 10);
    let used = 0;
    try {
      const u = await restapi.send(new GetUsageCommand({ usagePlanId: plan.id, keyId: key.id, startDate: today, endDate: today }));
      used = (u.items?.[key.id ?? ""] ?? []).reduce((sum, d) => sum + (d[0] ?? 0), 0);
    } catch {}
    // Usage counts the calls that got through, this one included when it did.
    const over = status === 429 && used >= plan.quota.limit;
    out.push({ step: "Quota", result: over ? "fail" : "pass", text: `The plan allows ${plural(plan.quota.limit, "call")} a ${plan.quota.period.toLowerCase()}; the key has made ${num(used)} today${over ? ": it is over the quota, 429 Limit Exceeded" : ""}.` });
  }
  return out;
}

async function explainRest(api: TRestApi, b: TBody, reply: TReply, started: number, region: string): Promise<Pick<TRequestResult, "matched" | "checks" | "verdict" | "log">> {
  const checks: TCheck[] = [];
  const stage = api.stages.find((s) => s.name === b.stage);
  if (!stage) {
    checks.push({ step: "Stage", result: "fail", text: `The API has no stage named ${b.stage}${api.stages.length ? ` (it has ${api.stages.map((s) => s.name).join(", ")})` : ": deploy it to one first"}.` });
    return { matched: null, checks, verdict: verdictOf(reply.status, checks, ""), log: [] };
  }
  checks.push({ step: "Stage", result: "pass", text: `The stage ${b.stage} serves the deployment ${stage.deploymentId ?? "(none)"}.` });

  const templates = api.resources.flatMap((r) => r.methods.map((m) => ({ method: m.method, path: r.path, m })));
  const hit = bestMatch(templates, b.method, b.path || "/");
  if (!hit) {
    checks.push({ step: "Method", result: "fail", text: `No resource and method match ${b.method} ${b.path}: a REST API answers 403 Missing Authentication Token, which means "no such method" here, not a missing token.` });
    return { matched: null, checks, verdict: verdictOf(reply.status, checks, ""), log: [] };
  }
  const key = `${hit.method} ${hit.path}`;
  if (!stage.deployed.includes(key)) {
    checks.push({ step: "Method", result: "fail", text: `${b.method} ${b.path} matches ${key}, but the stage's deployment doesn't have it yet: 403 Missing Authentication Token. Deploy the API to ${b.stage}.` });
    return { matched: key, checks, verdict: verdictOf(reply.status, checks, ""), log: [] };
  }
  checks.push({ step: "Method", result: "pass", text: `${b.method} ${b.path} matches ${key}${hit.method === "ANY" ? " (ANY takes every method)" : ""}, and the stage's deployment has it.` });

  const m: TRestMethod = hit.m;
  const account = api.functions[0]?.arn.split(":")[4] || "000000000000";
  const arn = executeArn(region, account, api.id, `${b.stage}/${b.method}${b.path}`);
  if (api.policy) {
    const { denied, conditional } = policyDenies(api.policy, arn, `${b.stage}/${b.method}${b.path}`);
    if (denied.length) checks.push({ step: "Resource policy", result: "fail", text: `The API's resource policy denies execute-api:Invoke for this call (${statements(denied)}): 403 Forbidden.` });
    else checks.push({ step: "Resource policy", result: "info", text: conditional ? "The API has a resource policy with conditions the console doesn't evaluate." : "The API's resource policy doesn't deny this call." });
  }

  // The stage serves its deployment: whether it needs a key there, not in the method's current settings.
  const keyNeeded = stage.keyRequired.includes(key);
  if (keyNeeded !== m.apiKeyRequired) checks.push({ step: "API key", result: "info", text: `The method ${m.apiKeyRequired ? "now needs" : "no longer needs"} an API key, but the stage's deployment ${keyNeeded ? "still needs one" : "doesn't yet"}: deploy the API to ${b.stage} to change that.` });
  if (keyNeeded) checks.push(...(await keyChecks(api, b, reply.status)));

  const own = stage.methodSettings.find((s) => s.path === `${hit.path}/${hit.method}` || s.path === `${hit.path.replace(/^\//, "")}/${hit.method}`);
  const all = stage.methodSettings.find((s) => s.path === "*/*");
  const plan = keyNeeded ? api.plans.find((p) => p.stages.includes(b.stage) && p.throttle) : undefined;
  const limit = own ?? all ?? plan?.throttle ?? null;
  const where = own ? `the method's setting on ${b.stage}` : all ? `the stage ${b.stage}'s setting for every method` : plan ? `the usage plan ${plan.name}` : "the account's default";
  const { rate, burst } = limit ?? ACCOUNT_THROTTLE;
  const quotaFailed = checks.some((c) => c.step === "Quota" && c.result === "fail");
  if ((rate === 0 || burst === 0) && limit === (own ?? all)) checks.push({ step: "Throttling", result: "info", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}. The emulator doesn't throttle a REST API's method when its rate or burst is 0.` });
  else if (rate === 0 || burst === 0) checks.push({ step: "Throttling", result: "fail", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}, so every call gets 429 Too Many Requests.` });
  else if (reply.status === 429 && !quotaFailed) checks.push({ step: "Throttling", result: "fail", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}, and this call went over it (or over a usage plan's quota): 429.` });
  else checks.push({ step: "Throttling", result: "pass", text: `The limit (${where}) is ${num(rate)} requests a second with a burst of ${num(burst)}.` });

  let authorizerFailed = false;
  if (m.authorizationType === "NONE") checks.push({ step: "Authorizer", result: "pass", text: "The method has no authorizer: anyone may call it." });
  else if (m.authorizationType === "AWS_IAM") checks.push({ step: "Authorizer", result: "info", text: "The method needs a request signed with AWS credentials (SigV4). The console doesn't sign requests." });
  else {
    const a = api.authorizers.find((x) => x.id === m.authorizerId);
    if (!a) checks.push({ step: "Authorizer", result: "fail", text: "The method names an authorizer that doesn't exist." });
    else {
      const sources = (a.identitySource ?? "method.request.header.Authorization").split(",").map((s) => s.trim());
      const missing = sources.filter((s) => identityValue(b, s) === null);
      if (missing.length) checks.push({ step: "Authorizer", result: "fail", text: `The authorizer ${a.name} reads ${sources.join(", ")}, and the request has no ${missing.join(", ")}: 401 Unauthorized.` });
      else if (a.type === "COGNITO_USER_POOLS") {
        const claims = claimsOf(identityValue(b, sources[0]) ?? "");
        const pools = a.providerArns.map((p) => p.split("/").pop() ?? "");
        const iss = typeof claims?.iss === "string" ? claims.iss : "";
        if (!claims) checks.push({ step: "Authorizer", result: "fail", text: "The Authorization header isn't a JWT: 401 Unauthorized." });
        else if (!pools.some((p) => iss.endsWith(`/${p}`))) checks.push({ step: "Authorizer", result: "fail", text: `The token comes from ${iss || "no issuer"}, not from the user pool ${pools.join(", ")}: 401 Unauthorized.` });
        else checks.push({ step: "Authorizer", result: "pass", text: `The token comes from the user pool ${pools.join(", ")}.` });
      } else if (a.functionName) {
        const fn = { name: a.functionName, arn: api.functions.find((f) => f.name === a.functionName)?.arn ?? "" };
        const c = await authorizerAccess(fn, region, api.id, a.id, reply.status);
        if (c) checks.push(c);
        if (c?.result === "fail") {
          // The function is missing: nothing more to say.
        } else if (reply.status === 403) checks.push({ step: "Authorizer", result: "fail", text: `The authorizer function ${fn.name} returned a policy that denies the call: 403 Forbidden.` });
        else if (reply.status === 401) checks.push({ step: "Authorizer", result: "fail", text: `The authorizer function ${fn.name} refused the token: 401 Unauthorized.` });
        else checks.push({ step: "Authorizer", result: "pass", text: `The authorizer function ${fn.name} allowed the call.` });
      }
      authorizerFailed = checks.some((c) => c.step === "Authorizer" && c.result === "fail");
    }
  }

  let integration = "";
  let log: string[] = [];
  const i = m.integration;
  if (!i) checks.push({ step: "Integration", result: "fail", text: "The method has no integration: API Gateway answers 500." });
  else if (!authorizerFailed) {
    if ((i.type === "AWS_PROXY" || i.type === "AWS") && i.functionName) {
      integration = "lambda";
      const fn = functionOfUri(i.uri);
      if (fn) {
        const c = await lambdaCheck("Integration", fn, region, api.id, [`${b.stage}/${b.method}${b.path}`, `${b.stage}/${hit.method}${hit.path}`], reply.status);
        checks.push(c.result === "pass" || c.result === "info" ? { ...c, result: "pass", text: `${i.type === "AWS_PROXY" ? "Lambda proxy" : "Lambda, with mapping templates"}. ${c.text}` } : c);
        if (reply.status >= 500 && c.result !== "fail") log = await logSince(fn.name, started);
      }
    } else if (i.type === "MOCK") {
      integration = "mock";
      checks.push({ step: "Integration", result: "pass", text: "A mock integration: API Gateway answers from the method's mapping template, without calling anything." });
    } else checks.push({ step: "Integration", result: "info", text: `A ${i.type} integration to ${i.uri ?? "(no URI)"}: the console doesn't explain it further.` });
  }
  if (log.length) checks.push({ step: "Function", result: "info", text: "The function's log since the call is below: it says why it failed." });
  return { matched: key, checks, verdict: verdictOf(reply.status, checks, successText(reply.status, integration)), log };
}

export async function sendRequest(b: TBody): Promise<TRequestResult> {
  const { ca, config } = await getClients();
  const api = b.kind === "http" ? await getHttpApi(b.id) : await getRestApi(b.id);
  const base = stageUrl(config.endpoint, b.id, b.kind, b.stage);
  const url = `${base}${b.path}${b.query ? `?${b.query}` : ""}`;
  const started = Date.now();
  const reply = await send(url, b, ca);
  const why = api.kind === "http" ? await explainHttp(api, b, reply, started, config.region, config.endpoint) : await explainRest(api, b, reply, started, config.region);
  return { url, ...reply, ...why };
}
