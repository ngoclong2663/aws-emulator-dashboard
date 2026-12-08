/**
 * Pure rules for API Gateway: matching a request to a route or a resource,
 * reading Lambda permissions and resource policies, and reading a JWT's claims.
 * The Rust API (backend/crates/apigateway) follows the same rules.
 */

/** The function in a Lambda integration's URI: a function ARN, or API Gateway's invocation path around one. */
export function functionOfUri(uri: string | null | undefined): { name: string; arn: string } | null {
  if (!uri) return null;
  const m = /(arn:aws[a-z-]*:lambda:[a-z0-9-]+:\d{12}:function:([A-Za-z0-9_-]+)(?::[A-Za-z0-9$_-]+)?)/.exec(uri);
  return m ? { arn: m[1], name: m[2] } : null;
}

/** AWS's wildcards in an ARN pattern: `*` any run of characters, `?` one. */
export function globMatch(pattern: string, value: string): boolean {
  const re = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${re}$`, "s").test(value);
}

const list = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : []);

type TStatement = Record<string, unknown>;

function statementsOf(policy: string | null | undefined): TStatement[] {
  if (!policy) return [];
  let doc: { Statement?: unknown };
  try {
    doc = JSON.parse(policy) as { Statement?: unknown };
  } catch {
    try {
      doc = JSON.parse(decodeURIComponent(policy)) as { Statement?: unknown };
    } catch {
      return [];
    }
  }
  const s = doc?.Statement;
  return (Array.isArray(s) ? s : s === undefined ? [] : [s]).filter((x): x is TStatement => typeof x === "object" && x !== null);
}

/** The source ARN conditions of a statement (`ArnLike`, `ArnEquals`, `StringLike`, `StringEquals` on aws:SourceArn). */
function sourceArnsOf(s: TStatement): string[] | null {
  const condition = s.Condition;
  if (typeof condition !== "object" || condition === null) return null;
  for (const tests of Object.values(condition)) {
    if (typeof tests !== "object" || tests === null) continue;
    const found = Object.entries(tests).find(([k]) => k.toLowerCase() === "aws:sourcearn");
    if (found) return list(found[1]);
  }
  return null;
}

/**
 * The statement of a function's policy that lets API Gateway call it for one of `sourceArns`
 * (its Sid, or "(no Sid)"), or null when none does.
 */
export function permissionFor(policy: string | null | undefined, sourceArns: string[]): string | null {
  for (const s of statementsOf(policy)) {
    if (s.Effect !== "Allow") continue;
    const actions = list(s.Action).map((a) => a.toLowerCase());
    if (!actions.some((a) => a === "lambda:invokefunction" || a === "lambda:*" || a === "*")) continue;
    const p = s.Principal;
    const services = p === "*" ? ["*"] : typeof p === "object" && p !== null ? [...list((p as Record<string, unknown>).Service), ...list((p as Record<string, unknown>).AWS)] : [];
    if (!services.some((v) => v === "apigateway.amazonaws.com" || v === "*")) continue;
    const patterns = sourceArnsOf(s);
    if (patterns && !sourceArns.some((arn) => patterns.some((pattern) => globMatch(pattern, arn)))) continue;
    return typeof s.Sid === "string" && s.Sid ? s.Sid : "(no Sid)";
  }
  return null;
}

/** The ARN API Gateway calls a function with: `arn:aws:execute-api:<region>:<account>:<api>/<rest>`. */
export const executeArn = (region: string, account: string, apiId: string, rest: string) => `arn:aws:execute-api:${region}:${account}:${apiId}/${rest}`;

/** An HTTP API route's part of the ARN: "GET /items/{id}" → "GET/items/{id}", "$default" → "$default". */
export const routeArnPart = (key: string) => (key === "$default" ? "$default" : key.replace(" /", "/"));

type TTemplate = { method: string; path: string };

/** How well a path template matches a path, or null. Higher is more specific. */
function pathScore(template: string, path: string): number | null {
  const t = template === "/" ? [] : template.split("/").slice(1);
  const p = path === "/" ? [] : path.split("/").slice(1);
  let literal = 0;
  for (let i = 0; i < t.length; i++) {
    const seg = t[i];
    if (/^\{[^}]+\+\}$/.test(seg)) {
      // A greedy variable takes the rest, at least one segment.
      if (p.length <= i) return null;
      return literal * 100 + i * 10;
    }
    if (i >= p.length) return null;
    if (/^\{[^}]+\}$/.test(seg)) continue;
    if (seg !== p[i]) return null;
    literal++;
  }
  if (t.length !== p.length) return null;
  return 100_000 + literal * 100 + t.length * 10;
}

/** The best template for a request: exact paths beat variables, variables beat greedy ones, a method beats ANY. */
export function bestMatch<T extends TTemplate>(templates: T[], method: string, path: string): T | null {
  let best: T | null = null;
  let bestScore = -1;
  for (const t of templates) {
    if (t.method !== method && t.method !== "ANY") continue;
    const score = pathScore(t.path, path);
    if (score === null) continue;
    const total = score * 2 + (t.method === method ? 1 : 0);
    if (total > bestScore) {
      best = t;
      bestScore = total;
    }
  }
  return best;
}

/** Splits "GET /items/{id}" into method and path; null for "$default". */
export function splitRouteKey(key: string): TTemplate | null {
  const i = key.indexOf(" ");
  return key === "$default" || i < 0 ? null : { method: key.slice(0, i), path: key.slice(i + 1) };
}

/** The values of a path's variables under a template ({ id: "42" }, { proxy: "a/b" }). */
export function pathParameters(template: string, path: string): Record<string, string> {
  const t = template.split("/").slice(1);
  const p = path.split("/").slice(1);
  const out: Record<string, string> = {};
  t.forEach((seg, i) => {
    const greedy = /^\{([^}]+)\+\}$/.exec(seg);
    if (greedy) out[greedy[1]] = p.slice(i).join("/");
    else {
      const v = /^\{([^}]+)\}$/.exec(seg);
      if (v && p[i] !== undefined) out[v[1]] = p[i];
    }
  });
  return out;
}

export type TClaims = Record<string, unknown>;

/** A JWT's claims, read without checking its signature; null when it isn't a JWT. */
export function claimsOf(token: string): TClaims | null {
  const parts = token.replace(/^Bearer\s+/i, "").trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
    const claims = JSON.parse(json) as unknown;
    return typeof claims === "object" && claims !== null && !Array.isArray(claims) ? (claims as TClaims) : null;
  } catch {
    return null;
  }
}

/** The user pool in a Cognito issuer, whether AWS's form or the emulator's (`https://127.0.0.1:<port>/<pool>`). */
export const poolOfIssuer = (issuer: string) => /\/([a-z]{2}-[a-z]+-\d_[A-Za-z0-9]+)\/?$/.exec(issuer)?.[1] ?? null;

/** Whether a token's issuer is the one an authorizer expects: equal, or the same Cognito user pool. */
export function sameIssuer(expected: string, actual: string): boolean {
  if (expected.replace(/\/$/, "") === actual.replace(/\/$/, "")) return true;
  const a = poolOfIssuer(expected);
  return a !== null && a === poolOfIssuer(actual);
}

/** A resource policy's explicit denies of execute-api:Invoke that match a call (by Sid), and whether any carry conditions. */
export function policyDenies(policy: string | null | undefined, arn: string, stageMethodPath: string): { denied: string[]; conditional: boolean } {
  const denied: string[] = [];
  let conditional = false;
  for (const s of statementsOf(policy)) {
    if (s.Effect !== "Deny") continue;
    const actions = list(s.Action).map((a) => a.toLowerCase());
    if (!actions.some((a) => a === "execute-api:invoke" || a === "execute-api:*" || a === "*")) continue;
    const resources = list(s.Resource);
    const hits = resources.some((r) => globMatch(r, arn) || (r.startsWith("execute-api:") && globMatch(r.slice("execute-api:".length), `/${stageMethodPath}`)));
    if (!hits) continue;
    if (s.Condition) {
      conditional = true;
      continue;
    }
    denied.push(typeof s.Sid === "string" && s.Sid ? s.Sid : "(no Sid)");
  }
  return { denied, conditional };
}

/** True when an integration URL points at the emulator itself, which proxies it; anything else gets a redirect. */
export function isEmulatorUrl(url: string, emulatorEndpoint: string): boolean {
  try {
    const u = new URL(url);
    const e = new URL(emulatorEndpoint);
    return u.hostname === e.hostname || u.hostname === "127.0.0.1" || u.hostname === "localhost";
  } catch {
    return false;
  }
}

/** API Gateway's method settings key ("~1orders~1{id}/GET") as a path ("/orders/{id}/GET"). */
export const settingsPath = (key: string) => key.replace(/~1/g, "/");

/** The default limits of an account in a Region. */
export const ACCOUNT_THROTTLE = { rate: 10_000, burst: 5_000 };
