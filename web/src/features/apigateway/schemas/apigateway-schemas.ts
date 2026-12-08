import { z } from "zod";

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export const ROUTE_METHODS = [...METHODS, "ANY"] as const;
export const QUOTA_PERIODS = ["DAY", "WEEK", "MONTH"] as const;
export const PAYLOAD_VERSIONS = ["2.0", "1.0"] as const;

const apiId = z.string().trim().regex(/^[a-z0-9]{1,32}$/, "An API ID such as a1b2c3d4e5");
const childId = (what: string) => z.string().trim().regex(/^[a-z0-9]{1,32}$/, `Pick ${what}`);
const name = (what: string, max = 128) => z.string().trim().min(1, `Enter a ${what} name`).max(max, `At most ${max} characters`);
const stageName = z
  .string()
  .trim()
  .regex(/^(\$default|[A-Za-z0-9_-]{1,128})$/, "$default, or letters, digits, - and _");
const functionName = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "Pick a function");
const rate = z.number({ error: "Enter a number" }).min(0, "At least 0").max(10_000, "At most 10,000");
const burst = z.number({ error: "Enter a whole number" }).int("Enter a whole number").min(0, "At least 0").max(5_000, "At most 5,000");
export const throttleSchema = z.object({ rate, burst });

const pathText = z
  .string()
  .trim()
  .regex(/^\/[^\s?#]*$/, "A path that starts with /, without ? or #");

/** "GET /items/{id}", "ANY /{proxy+}" or "$default", as AWS checks it. */
export const routeKey = z
  .string()
  .trim()
  .refine((v) => {
    if (v === "$default") return true;
    const m = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|ANY) (\/\S*)$/.exec(v);
    if (!m) return false;
    const segments = m[2].split("/").slice(1);
    if (m[2] === "/") return true;
    return segments.every((s, i) => s !== "" && (!/\+}$/.test(s) || (i === segments.length - 1 && /^\{[A-Za-z0-9_]+\+\}$/.test(s))) && (!s.includes("{") || /^\{[A-Za-z0-9_]+\+?\}$/.test(s)));
  }, 'A method and a path, such as "GET /items/{id}", or $default');

export const kindSchema = z.enum(["http", "rest"]);

export const apiQuerySchema = z.object({ id: apiId });
export const childQuerySchema = (what: string) => z.object({ apiId, id: childId(what) });
export const stageQuerySchema = z.object({ apiId, name: stageName });

const headerSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,128}$/, "A header name"),
  value: z.string().max(8_192, "At most 8,192 characters"),
});

export const requestSchema = z.object({
  id: apiId,
  kind: kindSchema,
  stage: stageName,
  method: z.enum(METHODS),
  path: pathText,
  query: z
    .string()
    .trim()
    .max(2_048, "At most 2,048 characters")
    .regex(/^[^\s#]*$/, "No spaces or #")
    .transform((v) => v.replace(/^\?/, ""))
    .default(""),
  headers: z.array(headerSchema).max(20, "At most 20 headers").default([]),
  body: z.string().max(65_536, "At most 64 KB").default(""),
});

const corsList = (max: number) => z.array(z.string().trim().min(1).max(256)).max(max);
export const corsSchema = z.object({
  allowOrigins: corsList(20).default([]),
  allowMethods: z.array(z.enum([...ROUTE_METHODS, "*"])).max(9).default([]),
  allowHeaders: corsList(20).default([]),
  exposeHeaders: corsList(20).default([]),
  maxAge: z.number().int("Enter a whole number").min(-1, "At least -1").max(86_400, "At most 86,400").nullable().default(null),
  allowCredentials: z.boolean().default(false),
});

/** No `id`: create an HTTP API (with a `$default` stage when asked). With `id`: change it. */
export const httpApiSchema = z.object({
  id: apiId.optional(),
  name: name("API"),
  description: z.string().trim().max(1_024, "At most 1,024 characters").default(""),
  defaultStage: z.boolean().default(true),
  cors: corsSchema.nullable().default(null),
});

export const routeSchema = z
  .object({
    apiId,
    id: childId("a route").optional(),
    key: routeKey,
    integrationId: childId("an integration").nullable().default(null),
    authorizationType: z.enum(["NONE", "JWT", "CUSTOM"]).default("NONE"),
    authorizerId: childId("an authorizer").nullable().default(null),
    scopes: z.array(z.string().trim().min(1).max(256)).max(10, "At most 10 scopes").default([]),
  })
  .superRefine((v, ctx) => {
    if (v.authorizationType !== "NONE" && !v.authorizerId) ctx.addIssue({ code: "custom", path: ["authorizerId"], message: "Pick an authorizer" });
    if (v.authorizationType !== "JWT" && v.scopes.length) ctx.addIssue({ code: "custom", path: ["scopes"], message: "Only a JWT authorizer checks scopes" });
  });

export const integrationSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("lambda"), apiId, id: childId("an integration").optional(), functionName, payloadVersion: z.enum(PAYLOAD_VERSIONS).default("2.0"), timeoutMs: z.number().int().min(50, "At least 50 ms").max(30_000, "At most 30,000 ms").default(30_000) }),
  z.object({
    type: z.literal("http"),
    apiId,
    id: childId("an integration").optional(),
    url: z.url({ protocol: /^https?$/, error: "An http:// or https:// URL" }).max(2_048),
    method: z.enum([...ROUTE_METHODS]).default("ANY"),
    timeoutMs: z.number().int().min(50, "At least 50 ms").max(30_000, "At most 30,000 ms").default(30_000),
  }),
]);

const identitySource = z
  .array(
    z
      .string()
      .trim()
      .regex(/^\$(request\.(header|querystring)\.[A-Za-z0-9_.-]+|context\.[A-Za-z0-9_.]+|stageVariables\.[A-Za-z0-9_]+)$/, "Such as $request.header.Authorization"),
  )
  .min(1, "Give at least one identity source")
  .max(5, "At most 5");

export const authorizerSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("jwt"),
    apiId,
    id: childId("an authorizer").optional(),
    name: name("authorizer"),
    identitySource: identitySource.default(["$request.header.Authorization"]),
    issuer: z.url({ protocol: /^https$/, error: "An https:// issuer URL" }),
    audience: z.array(z.string().trim().min(1).max(256)).min(1, "Give at least one audience (a client ID)").max(10, "At most 10"),
  }),
  z.object({
    type: z.literal("lambda"),
    apiId,
    id: childId("an authorizer").optional(),
    name: name("authorizer"),
    identitySource: identitySource.default(["$request.header.Authorization"]),
    functionName,
    simpleResponses: z.boolean().default(true),
    ttl: z.number().int("Enter a whole number").min(0, "At least 0").max(3_600, "At most 3,600").default(0),
  }),
]);

const variables = z.record(z.string().regex(/^[A-Za-z0-9_]{1,64}$/, "Letters, digits and _"), z.string().max(512)).default({});

export const httpStageSchema = z.object({
  apiId,
  create: z.boolean().default(false),
  name: stageName,
  autoDeploy: z.boolean().default(true),
  throttle: throttleSchema.nullable().default(null),
  routeSettings: z.array(z.object({ routeKey, rate, burst })).max(50).default([]),
  /** A log group name; null turns access logs off. */
  accessLogGroup: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_\-/.#]{1,512}$/, "A log group name")
    .nullable()
    .default(null),
  accessLogFormat: z.string().trim().max(1_024).default("$context.requestId $context.routeKey $context.status"),
  variables,
});

export const deploySchema = z.object({ id: apiId, kind: kindSchema, stage: stageName, description: z.string().trim().max(1_024).default("") });

export const permissionSchema = z.object({ id: apiId, functionName });

export const restStageSchema = z.object({ id: apiId, stage: stageName, throttle: throttleSchema.nullable() });

export const keySchema = z.object({
  id: childId("a key").optional(),
  name: name("key", 1_024),
  description: z.string().trim().max(1_024).default(""),
  enabled: z.boolean().default(true),
});

export const quotaSchema = z.object({ limit: z.number().int("Enter a whole number").min(1, "At least 1").max(1_000_000_000), period: z.enum(QUOTA_PERIODS) });

export const usagePlanSchema = z.object({
  id: childId("a usage plan").optional(),
  name: name("usage plan"),
  description: z.string().trim().max(1_024).default(""),
  throttle: throttleSchema.nullable().default(null),
  quota: quotaSchema.nullable().default(null),
  stages: z.array(z.object({ apiId, stage: stageName })).max(20).default([]),
  keyIds: z.array(childId("a key")).max(100).default([]),
});

export const keyQuerySchema = z.object({ id: childId("a key") });
export const planQuerySchema = z.object({ id: childId("a usage plan") });

export type TRequestBody = z.input<typeof requestSchema>;
export type THttpApiBody = z.input<typeof httpApiSchema>;
export type TRouteBody = z.input<typeof routeSchema>;
export type TIntegrationBody = z.input<typeof integrationSchema>;
export type TAuthorizerBody = z.input<typeof authorizerSchema>;
export type THttpStageBody = z.input<typeof httpStageSchema>;
export type TDeployBody = z.input<typeof deploySchema>;
export type TPermissionBody = z.input<typeof permissionSchema>;
export type TRestStageBody = z.input<typeof restStageSchema>;
export type TKeyBody = z.input<typeof keySchema>;
export type TUsagePlanBody = z.input<typeof usagePlanSchema>;
