import { apiClient } from "@/lib/api-client";

import type {
  TAuthorizerBody,
  TDeployBody,
  THttpApiBody,
  THttpStageBody,
  TIntegrationBody,
  TKeyBody,
  TPermissionBody,
  TRequestBody,
  TRestStageBody,
  TRouteBody,
  TUsagePlanBody,
} from "../schemas/apigateway-schemas";
import type { TApiKey, TApiSummary, THttpApi, TRequestResult, TRestApi, TUsage, TUsagePlan } from "../types";

export const fetchApis = () => apiClient.get<{ apis: TApiSummary[] }>("/apigateway/apis");
export const fetchHttpApi = (id: string) => apiClient.get<THttpApi>("/apigateway/http/detail", { id });
export const fetchRestApi = (id: string) => apiClient.get<TRestApi>("/apigateway/rest/detail", { id });
export const sendRequestApi = (body: TRequestBody) => apiClient.post<TRequestResult>("/apigateway/request", body);

export const putHttpApiApi = (body: THttpApiBody) => apiClient.put<{ id: string }>("/apigateway/http", body);
export const deleteHttpApiApi = (id: string) => apiClient.delete<void>("/apigateway/http", { query: { id } });
export const deleteRestApiApi = (id: string) => apiClient.delete<void>("/apigateway/rest", { query: { id } });
export const putRouteApi = (body: TRouteBody) => apiClient.put<{ id: string }>("/apigateway/http/routes", body);
export const deleteRouteApi = (apiId: string, id: string) => apiClient.delete<void>("/apigateway/http/routes", { query: { apiId, id } });
export const putIntegrationApi = (body: TIntegrationBody) => apiClient.put<{ id: string }>("/apigateway/http/integrations", body);
export const deleteIntegrationApi = (apiId: string, id: string) => apiClient.delete<void>("/apigateway/http/integrations", { query: { apiId, id } });
export const putAuthorizerApi = (body: TAuthorizerBody) => apiClient.put<{ id: string }>("/apigateway/http/authorizers", body);
export const deleteAuthorizerApi = (apiId: string, id: string) => apiClient.delete<void>("/apigateway/http/authorizers", { query: { apiId, id } });
export const putHttpStageApi = (body: THttpStageBody) => apiClient.put<{ name: string }>("/apigateway/http/stages", body);
export const deleteHttpStageApi = (apiId: string, name: string) => apiClient.delete<void>("/apigateway/http/stages", { query: { apiId, name } });
export const deployApi = (body: TDeployBody) => apiClient.post<{ id: string }>("/apigateway/deploy", body);
export const allowFunctionApi = (body: TPermissionBody) => apiClient.post<{ statementId: string; sourceArn: string }>("/apigateway/permission", body);
export const putRestStageApi = (body: TRestStageBody) => apiClient.put<{ stage: string }>("/apigateway/rest/stages", body);

export const fetchKeys = () => apiClient.get<{ keys: TApiKey[] }>("/apigateway/keys");
export const fetchKeyValue = (id: string) => apiClient.get<{ id: string; value: string }>("/apigateway/keys/value", { id });
export const putKeyApi = (body: TKeyBody) => apiClient.put<{ id: string }>("/apigateway/keys", body);
export const deleteKeyApi = (id: string) => apiClient.delete<void>("/apigateway/keys", { query: { id } });
export const fetchPlans = () => apiClient.get<{ plans: TUsagePlan[] }>("/apigateway/usage-plans");
export const fetchUsage = (id: string) => apiClient.get<TUsage>("/apigateway/usage-plans/usage", { id });
export const putPlanApi = (body: TUsagePlanBody) => apiClient.put<{ id: string }>("/apigateway/usage-plans", body);
export const deletePlanApi = (id: string) => apiClient.delete<void>("/apigateway/usage-plans", { query: { id } });
