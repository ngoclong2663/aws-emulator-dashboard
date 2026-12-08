import "server-only";

import {
  GetDeploymentCommand,
  GetDeploymentsCommand as GetRestDeploymentsCommand,
  GetAuthorizersCommand as GetRestAuthorizersCommand,
  GetResourcesCommand,
  GetRestApiCommand,
  GetRestApisCommand,
  GetStagesCommand as GetRestStagesCommand,
  GetUsagePlanKeysCommand,
  GetUsagePlansCommand,
  type UsagePlan,
} from "@aws-sdk/client-api-gateway";
import { GetApiCommand, GetApisCommand, GetAuthorizersCommand, GetDeploymentsCommand, GetIntegrationsCommand, GetRoutesCommand, GetStagesCommand } from "@aws-sdk/client-apigatewayv2";
import { GetFunctionConfigurationCommand, GetPolicyCommand } from "@aws-sdk/client-lambda";

import type { TApiSummary, TDeployment, TFunctionAccess, THttpApi, TKeyRef, TPlanRef, TQuota, TRestApi, TRestResource, TRestStage, TThrottle } from "@/features/apigateway/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";

import { executeArn, functionOfUri, permissionFor, routeArnPart, settingsPath } from "./rules";
import { gateway, iso } from "./shared";

/** Where the console reaches an API: the emulator's main port. HTTP APIs' $default stage has no path of its own. */
export function stageUrl(endpoint: string, id: string, kind: "http" | "rest", stage: string | null): string {
  const base = `${endpoint}/_aws/execute-api/${id}`;
  if (stage === null || (kind === "http" && stage === "$default")) return base;
  return `${base}/${stage}`;
}

async function tokenPages<TItem>(page: (token: string | undefined) => Promise<{ items: TItem[] | undefined; next: string | undefined }>): Promise<TItem[]> {
  const out: TItem[] = [];
  let token: string | undefined;
  for (let i = 0; i < 50; i++) {
    const { items, next } = await page(token);
    out.push(...(items ?? []));
    if (!next) break;
    token = next;
  }
  return out;
}

const text = (v: string | null | undefined) => (v ? v : null);
const throttleOf = (rate: number | null | undefined, burst: number | null | undefined): TThrottle | null => (rate === undefined || rate === null) && (burst === undefined || burst === null) ? null : { rate: rate ?? 0, burst: burst ?? 0 };

export async function listApis(): Promise<{ apis: TApiSummary[] }> {
  const { apigateway, restapi, config } = await getClients();
  const [http, rest] = await Promise.all([
    tokenPages(async (NextToken) => {
      const out = await apigateway.send(new GetApisCommand({ NextToken }));
      return { items: out.Items, next: out.NextToken };
    }),
    tokenPages(async (position) => {
      const out = await restapi.send(new GetRestApisCommand({ position, limit: 500 }));
      return { items: out.items, next: out.position };
    }),
  ]);
  const apis: TApiSummary[] = [
    ...http.map((a) => {
      const kind = a.ProtocolType === "WEBSOCKET" ? ("websocket" as const) : ("http" as const);
      return {
        id: a.ApiId ?? "",
        name: a.Name ?? "",
        kind,
        description: text(a.Description),
        url: kind === "http" ? stageUrl(config.endpoint, a.ApiId ?? "", "http", null) : null,
        awsEndpoint: text(a.ApiEndpoint),
        created: iso(a.CreatedDate),
        tags: a.Tags ?? {},
      };
    }),
    ...rest.map((a) => ({
      id: a.id ?? "",
      name: a.name ?? "",
      kind: "rest" as const,
      description: text(a.description),
      url: stageUrl(config.endpoint, a.id ?? "", "rest", null),
      awsEndpoint: `https://${a.id}.execute-api.${config.region}.amazonaws.com`,
      created: iso(a.createdDate),
      tags: a.tags ?? {},
    })),
  ];
  apis.sort((x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
  return { apis };
}

/** Whether each function may be called by API Gateway for the given source ARNs. */
export async function functionAccess(wanted: Map<string, { arn: string; sources: string[] }>, apiId: string): Promise<TFunctionAccess[]> {
  const { lambda, config } = await getClients();
  const out = await Promise.all(
    [...wanted.entries()].map(async ([name, { arn, sources }]): Promise<TFunctionAccess> => {
      const account = arn.split(":")[4] || "000000000000";
      const sourceArn = executeArn(config.region, account, apiId, "*");
      let exists = true;
      try {
        await lambda.send(new GetFunctionConfigurationCommand({ FunctionName: name }));
      } catch (err) {
        if ((err as { name?: string } | null)?.name === "ResourceNotFoundException") exists = false;
        else throw err;
      }
      let policy: string | undefined;
      if (exists) {
        try {
          policy = (await lambda.send(new GetPolicyCommand({ FunctionName: name }))).Policy;
        } catch (err) {
          if ((err as { name?: string } | null)?.name !== "ResourceNotFoundException") throw err;
        }
      }
      const arns = sources.map((s) => executeArn(config.region, account, apiId, s));
      return { name, arn, exists, allowedBy: exists ? permissionFor(policy, arns) : null, sourceArn };
    }),
  );
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

const deploymentOf = (d: { DeploymentId?: string; DeploymentStatus?: string; AutoDeployed?: boolean; CreatedDate?: Date; Description?: string }): TDeployment => ({
  id: d.DeploymentId ?? "",
  status: text(d.DeploymentStatus),
  autoDeployed: d.AutoDeployed ?? false,
  created: iso(d.CreatedDate),
  description: text(d.Description),
});

const newestFirst = (a: TDeployment, b: TDeployment) => (b.created ?? "").localeCompare(a.created ?? "") || a.id.localeCompare(b.id);

export async function getHttpApi(id: string): Promise<THttpApi> {
  const { apigateway: client, config } = await getClients();
  const api = await gateway(() => client.send(new GetApiCommand({ ApiId: id })));
  if (api.ProtocolType === "WEBSOCKET") {
    throw new ApiError(400, "AWS_VALIDATION_ERROR", "This is a WebSocket API: the console shows HTTP and REST APIs");
  }
  const [routes, integrations, authorizers, stages, deployments] = await Promise.all([
    gateway(() => tokenPages(async (NextToken) => {
      const out = await client.send(new GetRoutesCommand({ ApiId: id, NextToken }));
      return { items: out.Items, next: out.NextToken };
    })),
    gateway(() => tokenPages(async (NextToken) => {
      const out = await client.send(new GetIntegrationsCommand({ ApiId: id, NextToken }));
      return { items: out.Items, next: out.NextToken };
    })),
    gateway(() => tokenPages(async (NextToken) => {
      const out = await client.send(new GetAuthorizersCommand({ ApiId: id, NextToken }));
      return { items: out.Items, next: out.NextToken };
    })),
    gateway(() => tokenPages(async (NextToken) => {
      const out = await client.send(new GetStagesCommand({ ApiId: id, NextToken }));
      return { items: out.Items, next: out.NextToken };
    })),
    gateway(() => tokenPages(async (NextToken) => {
      const out = await client.send(new GetDeploymentsCommand({ ApiId: id, NextToken }));
      return { items: out.Items, next: out.NextToken };
    })),
  ]);

  const routeList = routes
    .map((r) => ({
      id: r.RouteId ?? "",
      key: r.RouteKey ?? "",
      integrationId: r.Target?.startsWith("integrations/") ? r.Target.slice("integrations/".length) : null,
      authorizationType: r.AuthorizationType ?? "NONE",
      authorizerId: text(r.AuthorizerId),
      scopes: r.AuthorizationScopes ?? [],
    }))
    .sort((a, b) => a.key.localeCompare(b.key));

  const wanted = new Map<string, { arn: string; sources: string[] }>();
  const want = (uri: string | null | undefined, sources: string[]) => {
    const fn = functionOfUri(uri);
    if (!fn) return;
    const entry = wanted.get(fn.name) ?? { arn: fn.arn, sources: [] };
    entry.sources.push(...sources);
    wanted.set(fn.name, entry);
  };
  const stageNames = stages.length ? stages.map((s) => s.StageName ?? "$default") : ["$default"];

  const integrationList = integrations
    .map((i) => {
      const used = routeList.filter((r) => r.integrationId === i.IntegrationId);
      const fn = i.IntegrationType === "AWS_PROXY" ? functionOfUri(i.IntegrationUri) : null;
      if (fn) want(i.IntegrationUri, used.flatMap((r) => stageNames.map((s) => `${s}/${routeArnPart(r.key)}`)));
      return {
        id: i.IntegrationId ?? "",
        type: i.IntegrationType ?? "",
        uri: text(i.IntegrationUri),
        method: text(i.IntegrationMethod),
        payloadVersion: text(i.PayloadFormatVersion),
        timeoutMs: i.TimeoutInMillis ?? null,
        functionName: fn?.name ?? null,
        routes: used.map((r) => r.key),
      };
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const authorizerList = authorizers
    .map((a) => {
      const fn = a.AuthorizerType === "REQUEST" ? functionOfUri(a.AuthorizerUri) : null;
      if (fn) want(a.AuthorizerUri, [`authorizers/${a.AuthorizerId}`]);
      return {
        id: a.AuthorizerId ?? "",
        name: a.Name ?? "",
        type: a.AuthorizerType ?? "",
        identitySource: a.IdentitySource ?? [],
        issuer: text(a.JwtConfiguration?.Issuer),
        audience: a.JwtConfiguration?.Audience ?? [],
        functionName: fn?.name ?? null,
        simpleResponses: a.EnableSimpleResponses ?? false,
        payloadVersion: text(a.AuthorizerPayloadFormatVersion),
        ttl: a.AuthorizerResultTtlInSeconds ?? null,
        routes: routeList.filter((r) => r.authorizerId === a.AuthorizerId).map((r) => r.key),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const stageList = stages
    .map((s) => {
      const arn = s.AccessLogSettings?.DestinationArn;
      return {
        name: s.StageName ?? "",
        url: stageUrl(config.endpoint, id, "http", s.StageName ?? "$default"),
        autoDeploy: s.AutoDeploy ?? false,
        deploymentId: text(s.DeploymentId),
        throttle: throttleOf(s.DefaultRouteSettings?.ThrottlingRateLimit, s.DefaultRouteSettings?.ThrottlingBurstLimit),
        routeSettings: Object.entries(s.RouteSettings ?? {})
          .filter(([, v]) => v.ThrottlingRateLimit !== undefined || v.ThrottlingBurstLimit !== undefined)
          .map(([routeKey, v]) => ({ routeKey, rate: v.ThrottlingRateLimit ?? 0, burst: v.ThrottlingBurstLimit ?? 0 }))
          .sort((a, b) => a.routeKey.localeCompare(b.routeKey)),
        accessLog: arn ? { arn, logGroup: /:log-group:([^:]+)/.exec(arn)?.[1] ?? null, format: text(s.AccessLogSettings?.Format) } : null,
        variables: s.StageVariables ?? {},
        updated: iso(s.LastUpdatedDate),
      };
    })
    .sort((a, b) => (a.name === "$default" ? -1 : b.name === "$default" ? 1 : a.name.localeCompare(b.name)));

  const c = api.CorsConfiguration;
  return {
    id,
    name: api.Name ?? "",
    kind: "http",
    description: text(api.Description),
    url: stageUrl(config.endpoint, id, "http", null),
    awsEndpoint: text(api.ApiEndpoint),
    created: iso(api.CreatedDate),
    tags: api.Tags ?? {},
    cors: c
      ? {
          allowOrigins: c.AllowOrigins ?? [],
          allowMethods: c.AllowMethods ?? [],
          allowHeaders: c.AllowHeaders ?? [],
          exposeHeaders: c.ExposeHeaders ?? [],
          maxAge: c.MaxAge ?? null,
          allowCredentials: c.AllowCredentials ?? false,
        }
      : null,
    routes: routeList,
    integrations: integrationList,
    authorizers: authorizerList,
    stages: stageList,
    deployments: deployments.map(deploymentOf).sort(newestFirst),
    functions: await functionAccess(wanted, id),
  };
}

const quotaOf = (q: UsagePlan["quota"]): TQuota | null => (q?.limit ? { limit: q.limit, period: q.period ?? "DAY", offset: q.offset ?? 0 } : null);

/** Every usage plan with its keys. */
export async function allPlans(): Promise<(TPlanRef & { description: string | null; apiStages: { apiId: string; stage: string }[] })[]> {
  const { restapi } = await getClients();
  const plans = await tokenPages(async (position) => {
    const out = await restapi.send(new GetUsagePlansCommand({ position, limit: 500 }));
    return { items: out.items, next: out.position };
  });
  return Promise.all(
    plans.map(async (p) => {
      const keys = await tokenPages(async (position) => {
        const out = await restapi.send(new GetUsagePlanKeysCommand({ usagePlanId: p.id, position, limit: 500 }));
        return { items: out.items, next: out.position };
      });
      const apiStages = (p.apiStages ?? []).map((s) => ({ apiId: s.apiId ?? "", stage: s.stage ?? "" }));
      return {
        id: p.id ?? "",
        name: p.name ?? "",
        description: text(p.description),
        stages: apiStages.map((s) => s.stage),
        apiStages,
        throttle: throttleOf(p.throttle?.rateLimit, p.throttle?.burstLimit),
        quota: quotaOf(p.quota),
        keys: keys.map((k): TKeyRef => ({ id: k.id ?? "", name: k.name ?? "", enabled: true })).sort((a, b) => a.name.localeCompare(b.name)),
      };
    }),
  );
}

export async function getRestApi(id: string): Promise<TRestApi> {
  const { restapi: client, config } = await getClients();
  const api = await gateway(() => client.send(new GetRestApiCommand({ restApiId: id })));
  const [resources, authorizers, stages, deployments, plans] = await Promise.all([
    gateway(() =>
      tokenPages(async (position) => {
        const out = await client.send(new GetResourcesCommand({ restApiId: id, position, limit: 500, embed: ["methods"] }));
        return { items: out.items, next: out.position };
      }),
    ),
    gateway(() => client.send(new GetRestAuthorizersCommand({ restApiId: id, limit: 500 })).then((o) => o.items ?? [])),
    gateway(() => client.send(new GetRestStagesCommand({ restApiId: id })).then((o) => o.item ?? [])),
    gateway(() => client.send(new GetRestDeploymentsCommand({ restApiId: id, limit: 500 })).then((o) => o.items ?? [])),
    allPlans(),
  ]);

  const wanted = new Map<string, { arn: string; sources: string[] }>();
  const stageNames = stages.length ? stages.map((s) => s.stageName ?? "") : ["*"];
  const want = (uri: string | null | undefined, sources: string[]) => {
    const fn = functionOfUri(uri);
    if (!fn) return;
    const entry = wanted.get(fn.name) ?? { arn: fn.arn, sources: [] };
    entry.sources.push(...sources);
    wanted.set(fn.name, entry);
  };

  const resourceList: TRestResource[] = resources
    .map((r) => ({
      id: r.id ?? "",
      path: r.path ?? "/",
      parentId: text(r.parentId),
      methods: Object.entries(r.resourceMethods ?? {})
        .map(([method, m]) => {
          const i = m.methodIntegration;
          const fn = i && (i.type === "AWS_PROXY" || i.type === "AWS") ? functionOfUri(i.uri) : null;
          if (fn) want(i?.uri, stageNames.map((s) => `${s}/${method}${r.path ?? "/"}`));
          return {
            method,
            authorizationType: m.authorizationType ?? "NONE",
            authorizerId: text(m.authorizerId),
            apiKeyRequired: m.apiKeyRequired ?? false,
            integration: i ? { type: i.type ?? "", uri: text(i.uri), httpMethod: text(i.httpMethod), functionName: fn?.name ?? null } : null,
          };
        })
        .sort((a, b) => a.method.localeCompare(b.method)),
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const authorizerList = authorizers
    .map((a) => {
      const fn = a.type === "TOKEN" || a.type === "REQUEST" ? functionOfUri(a.authorizerUri) : null;
      if (fn) want(a.authorizerUri, [`authorizers/${a.id}`]);
      return {
        id: a.id ?? "",
        name: a.name ?? "",
        type: a.type ?? "",
        identitySource: text(a.identitySource),
        functionName: fn?.name ?? null,
        providerArns: a.providerARNs ?? [],
        ttl: a.authorizerResultTtlInSeconds ?? null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const deployed = new Map<string, { methods: string[]; keyRequired: string[] }>();
  await Promise.all(
    [...new Set(stages.map((s) => s.deploymentId).filter((d): d is string => Boolean(d)))].map(async (deploymentId) => {
      const d = await client.send(new GetDeploymentCommand({ restApiId: id, deploymentId, embed: ["apisummary"] }));
      const all = Object.entries(d.apiSummary ?? {}).flatMap(([path, methods]) => Object.entries(methods ?? {}).map(([m, settings]) => ({ key: `${m} ${path}`, apiKey: settings.apiKeyRequired ?? false })));
      deployed.set(deploymentId, { methods: all.map((x) => x.key).sort(), keyRequired: all.filter((x) => x.apiKey).map((x) => x.key).sort() });
    }),
  );

  const stageList: TRestStage[] = stages
    .map((s) => ({
      name: s.stageName ?? "",
      url: stageUrl(config.endpoint, id, "rest", s.stageName ?? ""),
      deploymentId: text(s.deploymentId),
      variables: s.variables ?? {},
      methodSettings: Object.entries(s.methodSettings ?? {})
        .filter(([, v]) => v.throttlingRateLimit !== undefined || v.throttlingBurstLimit !== undefined)
        .map(([path, v]) => ({ path: settingsPath(path), rate: v.throttlingRateLimit ?? 0, burst: v.throttlingBurstLimit ?? 0 }))
        .sort((a, b) => a.path.localeCompare(b.path)),
      created: iso(s.createdDate),
      updated: iso(s.lastUpdatedDate),
      deployed: s.deploymentId ? (deployed.get(s.deploymentId)?.methods ?? []) : [],
      keyRequired: s.deploymentId ? (deployed.get(s.deploymentId)?.keyRequired ?? []) : [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    id,
    name: api.name ?? "",
    kind: "rest",
    description: text(api.description),
    url: stageUrl(config.endpoint, id, "rest", null),
    awsEndpoint: `https://${id}.execute-api.${config.region}.amazonaws.com`,
    created: iso(api.createdDate),
    tags: api.tags ?? {},
    endpointType: api.endpointConfiguration?.types?.[0] ?? null,
    apiKeySource: text(api.apiKeySource),
    policy: api.policy ? api.policy.replace(/\\"/g, '"') : null,
    resources: resourceList,
    authorizers: authorizerList,
    stages: stageList,
    deployments: deployments
      .map((d) => ({ id: d.id ?? "", status: null, autoDeployed: false, created: iso(d.createdDate), description: text(d.description) }))
      .sort(newestFirst),
    plans: plans
      .filter((p) => p.apiStages.some((s) => s.apiId === id))
      .map((p) => ({ id: p.id, name: p.name, stages: p.apiStages.filter((s) => s.apiId === id).map((s) => s.stage), throttle: p.throttle, quota: p.quota, keys: p.keys })),
    functions: await functionAccess(wanted, id),
  };
}
