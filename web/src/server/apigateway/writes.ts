import "server-only";

import { CreateDeploymentCommand as CreateRestDeploymentCommand, DeleteRestApiCommand, GetStageCommand as GetRestStageCommand, UpdateStageCommand as UpdateRestStageCommand } from "@aws-sdk/client-api-gateway";
import {
  CreateApiCommand,
  CreateAuthorizerCommand,
  CreateDeploymentCommand,
  CreateIntegrationCommand,
  CreateRouteCommand,
  CreateStageCommand,
  DeleteAccessLogSettingsCommand,
  DeleteApiCommand,
  DeleteAuthorizerCommand,
  DeleteCorsConfigurationCommand,
  DeleteIntegrationCommand,
  DeleteRouteCommand,
  DeleteRouteSettingsCommand,
  DeleteStageCommand,
  GetApiCommand,
  GetStageCommand,
  UpdateApiCommand,
  UpdateAuthorizerCommand,
  UpdateIntegrationCommand,
  UpdateRouteCommand,
  UpdateStageCommand,
} from "@aws-sdk/client-apigatewayv2";
import { AddPermissionCommand, GetFunctionConfigurationCommand, RemovePermissionCommand } from "@aws-sdk/client-lambda";
import type { z } from "zod";

import type { authorizerSchema, deploySchema, httpApiSchema, httpStageSchema, integrationSchema, permissionSchema, restStageSchema, routeSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { lambdaCall } from "@/server/lambda/shared";

import { executeArn } from "./rules";
import { AUTHORIZER_MISSING, gateway, INTEGRATION_MISSING, ROUTE_MISSING, STAGE_MISSING } from "./shared";

type TOut<T extends z.ZodType> = z.output<T>;

async function functionArn(name: string): Promise<string> {
  const { lambda } = await getClients();
  const c = await lambdaCall(() => lambda.send(new GetFunctionConfigurationCommand({ FunctionName: name })));
  return c.FunctionArn ?? "";
}

const corsOf = (c: NonNullable<TOut<typeof httpApiSchema>["cors"]>) => ({
  AllowOrigins: c.allowOrigins,
  AllowMethods: c.allowMethods,
  AllowHeaders: c.allowHeaders,
  ExposeHeaders: c.exposeHeaders,
  MaxAge: c.maxAge ?? undefined,
  AllowCredentials: c.allowCredentials,
});

export async function putHttpApi(b: TOut<typeof httpApiSchema>): Promise<{ id: string }> {
  const { apigateway: client } = await getClients();
  if (!b.id) {
    const out = await gateway(() => client.send(new CreateApiCommand({ Name: b.name, ProtocolType: "HTTP", Description: b.description || undefined, CorsConfiguration: b.cors ? corsOf(b.cors) : undefined })));
    const id = out.ApiId ?? "";
    if (b.defaultStage) await gateway(() => client.send(new CreateStageCommand({ ApiId: id, StageName: "$default", AutoDeploy: true })));
    return { id };
  }
  const id = b.id;
  await gateway(() => client.send(new UpdateApiCommand({ ApiId: id, Name: b.name, Description: b.description, CorsConfiguration: b.cors ? corsOf(b.cors) : undefined })));
  if (!b.cors) {
    const api = await gateway(() => client.send(new GetApiCommand({ ApiId: id })));
    if (api.CorsConfiguration) await gateway(() => client.send(new DeleteCorsConfigurationCommand({ ApiId: id })));
  }
  return { id };
}

export async function deleteHttpApi(id: string): Promise<void> {
  const { apigateway: client } = await getClients();
  await gateway(() => client.send(new DeleteApiCommand({ ApiId: id })));
}

export async function deleteRestApi(id: string): Promise<void> {
  const { restapi } = await getClients();
  await gateway(() => restapi.send(new DeleteRestApiCommand({ restApiId: id })));
}

export async function putRoute(b: TOut<typeof routeSchema>): Promise<{ id: string }> {
  const { apigateway: client } = await getClients();
  const fields = {
    ApiId: b.apiId,
    RouteKey: b.key,
    Target: b.integrationId ? `integrations/${b.integrationId}` : undefined,
    AuthorizationType: b.authorizationType,
    AuthorizerId: b.authorizationType === "NONE" ? undefined : (b.authorizerId ?? undefined),
    AuthorizationScopes: b.authorizationType === "JWT" ? b.scopes : undefined,
  };
  if (!b.id) {
    const out = await gateway(() => client.send(new CreateRouteCommand(fields)));
    return { id: out.RouteId ?? "" };
  }
  const routeId = b.id;
  await gateway(() => client.send(new UpdateRouteCommand({ ...fields, RouteId: routeId, Target: b.integrationId ? `integrations/${b.integrationId}` : "", AuthorizationScopes: b.authorizationType === "JWT" ? b.scopes : [] })), ROUTE_MISSING);
  return { id: routeId };
}

export async function deleteRoute(apiId: string, id: string): Promise<void> {
  const { apigateway: client } = await getClients();
  await gateway(() => client.send(new DeleteRouteCommand({ ApiId: apiId, RouteId: id })), ROUTE_MISSING);
}

export async function putIntegration(b: TOut<typeof integrationSchema>): Promise<{ id: string }> {
  const { apigateway: client } = await getClients();
  const fields =
    b.type === "lambda"
      ? { IntegrationType: "AWS_PROXY" as const, IntegrationUri: await functionArn(b.functionName), PayloadFormatVersion: b.payloadVersion, TimeoutInMillis: b.timeoutMs }
      : { IntegrationType: "HTTP_PROXY" as const, IntegrationUri: b.url, IntegrationMethod: b.method, PayloadFormatVersion: "1.0", TimeoutInMillis: b.timeoutMs };
  if (!b.id) {
    const out = await gateway(() => client.send(new CreateIntegrationCommand({ ApiId: b.apiId, ...fields })));
    return { id: out.IntegrationId ?? "" };
  }
  const integrationId = b.id;
  await gateway(() => client.send(new UpdateIntegrationCommand({ ApiId: b.apiId, IntegrationId: integrationId, ...fields })), INTEGRATION_MISSING);
  return { id: integrationId };
}

export async function deleteIntegration(apiId: string, id: string): Promise<void> {
  const { apigateway: client } = await getClients();
  await gateway(() => client.send(new DeleteIntegrationCommand({ ApiId: apiId, IntegrationId: id })), INTEGRATION_MISSING);
}

export async function putAuthorizer(b: TOut<typeof authorizerSchema>): Promise<{ id: string }> {
  const { apigateway: client, config } = await getClients();
  const fields =
    b.type === "jwt"
      ? { AuthorizerType: "JWT" as const, Name: b.name, IdentitySource: b.identitySource, JwtConfiguration: { Issuer: b.issuer, Audience: b.audience } }
      : {
          AuthorizerType: "REQUEST" as const,
          Name: b.name,
          IdentitySource: b.identitySource,
          AuthorizerUri: `arn:aws:apigateway:${config.region}:lambda:path/2015-03-31/functions/${await functionArn(b.functionName)}/invocations`,
          AuthorizerPayloadFormatVersion: "2.0",
          EnableSimpleResponses: b.simpleResponses,
          AuthorizerResultTtlInSeconds: b.ttl,
        };
  if (!b.id) {
    const out = await gateway(() => client.send(new CreateAuthorizerCommand({ ApiId: b.apiId, ...fields })));
    return { id: out.AuthorizerId ?? "" };
  }
  const authorizerId = b.id;
  await gateway(() => client.send(new UpdateAuthorizerCommand({ ApiId: b.apiId, AuthorizerId: authorizerId, ...fields })), AUTHORIZER_MISSING);
  return { id: authorizerId };
}

export async function deleteAuthorizer(apiId: string, id: string): Promise<void> {
  const { apigateway: client } = await getClients();
  await gateway(() => client.send(new DeleteAuthorizerCommand({ ApiId: apiId, AuthorizerId: id })), AUTHORIZER_MISSING);
}

export async function putHttpStage(b: TOut<typeof httpStageSchema>): Promise<{ name: string }> {
  const { apigateway: client, config } = await getClients();
  const throttle = (t: { rate: number; burst: number }) => ({ ThrottlingRateLimit: t.rate, ThrottlingBurstLimit: t.burst });
  const RouteSettings = Object.fromEntries(b.routeSettings.map((r) => [r.routeKey, throttle(r)]));
  // The emulator's account is always 000000000000.
  const AccessLogSettings = b.accessLogGroup ? { DestinationArn: `arn:aws:logs:${config.region}:000000000000:log-group:${b.accessLogGroup}`, Format: b.accessLogFormat } : undefined;
  if (b.create) {
    await gateway(() =>
      client.send(
        new CreateStageCommand({
          ApiId: b.apiId,
          StageName: b.name,
          AutoDeploy: b.autoDeploy,
          DefaultRouteSettings: b.throttle ? throttle(b.throttle) : undefined,
          RouteSettings,
          AccessLogSettings,
          StageVariables: b.variables,
        }),
      ),
    );
    return { name: b.name };
  }
  const current = await gateway(() => client.send(new GetStageCommand({ ApiId: b.apiId, StageName: b.name })), STAGE_MISSING);
  for (const key of Object.keys(current.RouteSettings ?? {})) {
    if (!(key in RouteSettings)) await gateway(() => client.send(new DeleteRouteSettingsCommand({ ApiId: b.apiId, StageName: b.name, RouteKey: key })), STAGE_MISSING);
  }
  await gateway(
    () =>
      client.send(
        new UpdateStageCommand({
          ApiId: b.apiId,
          StageName: b.name,
          AutoDeploy: b.autoDeploy,
          // Settings without throttle values clear the stage's throttle: the account's limits apply.
          DefaultRouteSettings: b.throttle ? throttle(b.throttle) : { DetailedMetricsEnabled: false },
          RouteSettings: Object.keys(RouteSettings).length ? RouteSettings : undefined,
          AccessLogSettings,
          // The map replaces the stage's variables.
          StageVariables: b.variables,
        }),
      ),
    STAGE_MISSING,
  );
  if (!AccessLogSettings && current.AccessLogSettings?.DestinationArn) await gateway(() => client.send(new DeleteAccessLogSettingsCommand({ ApiId: b.apiId, StageName: b.name })), STAGE_MISSING);
  return { name: b.name };
}

export async function deleteHttpStage(apiId: string, name: string): Promise<void> {
  const { apigateway: client } = await getClients();
  await gateway(() => client.send(new DeleteStageCommand({ ApiId: apiId, StageName: name })), STAGE_MISSING);
}

export async function deploy(b: TOut<typeof deploySchema>): Promise<{ id: string }> {
  const { apigateway, restapi } = await getClients();
  if (b.kind === "http") {
    const out = await gateway(() => apigateway.send(new CreateDeploymentCommand({ ApiId: b.id, StageName: b.stage, Description: b.description || undefined })), STAGE_MISSING);
    return { id: out.DeploymentId ?? "" };
  }
  const out = await gateway(() => restapi.send(new CreateRestDeploymentCommand({ restApiId: b.id, stageName: b.stage, description: b.description || undefined })));
  return { id: out.id ?? "" };
}

/** Lets API Gateway call the function for every route and stage of the API, with one statement per API. */
export async function allowFunction(b: TOut<typeof permissionSchema>): Promise<{ statementId: string; sourceArn: string }> {
  const { lambda, config } = await getClients();
  const arn = await functionArn(b.functionName);
  const sourceArn = executeArn(config.region, arn.split(":")[4] || "000000000000", b.id, "*");
  const statementId = `apigateway-${b.id}`;
  const add = () => lambda.send(new AddPermissionCommand({ FunctionName: b.functionName, StatementId: statementId, Action: "lambda:InvokeFunction", Principal: "apigateway.amazonaws.com", SourceArn: sourceArn }));
  try {
    await lambdaCall(add);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 409) throw err;
    // A statement with this ID exists: replace it.
    await lambdaCall(() => lambda.send(new RemovePermissionCommand({ FunctionName: b.functionName, StatementId: statementId })));
    await lambdaCall(add);
  }
  return { statementId, sourceArn };
}

export async function putRestStage(b: TOut<typeof restStageSchema>): Promise<{ stage: string }> {
  const { restapi } = await getClients();
  const t = b.throttle;
  const stage = await gateway(() => restapi.send(new GetRestStageCommand({ restApiId: b.id, stageName: b.stage })), STAGE_MISSING);
  if (!t && !stage.methodSettings?.["*/*"]) return { stage: b.stage };
  await gateway(
    () =>
      restapi.send(
        new UpdateRestStageCommand({
          restApiId: b.id,
          stageName: b.stage,
          patchOperations: t
            ? [
                { op: "replace", path: "/*/*/throttling/rateLimit", value: String(t.rate) },
                { op: "replace", path: "/*/*/throttling/burstLimit", value: String(t.burst) },
              ]
            : [{ op: "remove", path: "/*/*" }],
        }),
      ),
    STAGE_MISSING,
  );
  return { stage: b.stage };
}

