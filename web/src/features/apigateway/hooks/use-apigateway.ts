import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  allowFunctionApi,
  deleteAuthorizerApi,
  deleteHttpApiApi,
  deleteHttpStageApi,
  deleteIntegrationApi,
  deleteKeyApi,
  deletePlanApi,
  deleteRestApiApi,
  deleteRouteApi,
  deployApi,
  fetchApis,
  fetchHttpApi,
  fetchKeys,
  fetchPlans,
  fetchRestApi,
  fetchUsage,
  putAuthorizerApi,
  putHttpApiApi,
  putHttpStageApi,
  putIntegrationApi,
  putKeyApi,
  putPlanApi,
  putRestStageApi,
  putRouteApi,
} from "../api/apigateway-api";
import { apigatewayKeys } from "../query-keys";

export const useApis = () => useQuery({ queryKey: apigatewayKeys.apis(), queryFn: fetchApis });
export const useHttpApi = (id: string) => useQuery({ queryKey: apigatewayKeys.http(id), queryFn: () => fetchHttpApi(id), enabled: Boolean(id) });
export const useRestApi = (id: string) => useQuery({ queryKey: apigatewayKeys.rest(id), queryFn: () => fetchRestApi(id), enabled: Boolean(id) });
export const useKeys = () => useQuery({ queryKey: apigatewayKeys.keys(), queryFn: fetchKeys });
export const usePlans = () => useQuery({ queryKey: apigatewayKeys.plans(), queryFn: fetchPlans });
export const useUsage = (id: string) => useQuery({ queryKey: apigatewayKeys.usage(id), queryFn: () => fetchUsage(id), enabled: Boolean(id) });

/** Every write can change what any API Gateway page shows: refresh them all. */
function useGatewayMutation<TBody, TResult>(fn: (body: TBody) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => client.invalidateQueries({ queryKey: apigatewayKeys.all }) });
}

type TChild = { apiId: string; id: string };

export const usePutHttpApi = () => useGatewayMutation(putHttpApiApi);
export const useDeleteHttpApi = () => useGatewayMutation(deleteHttpApiApi);
export const useDeleteRestApi = () => useGatewayMutation(deleteRestApiApi);
export const usePutRoute = () => useGatewayMutation(putRouteApi);
export const useDeleteRoute = () => useGatewayMutation(({ apiId, id }: TChild) => deleteRouteApi(apiId, id));
export const usePutIntegration = () => useGatewayMutation(putIntegrationApi);
export const useDeleteIntegration = () => useGatewayMutation(({ apiId, id }: TChild) => deleteIntegrationApi(apiId, id));
export const usePutAuthorizer = () => useGatewayMutation(putAuthorizerApi);
export const useDeleteAuthorizer = () => useGatewayMutation(({ apiId, id }: TChild) => deleteAuthorizerApi(apiId, id));
export const usePutHttpStage = () => useGatewayMutation(putHttpStageApi);
export const useDeleteHttpStage = () => useGatewayMutation(({ apiId, name }: { apiId: string; name: string }) => deleteHttpStageApi(apiId, name));
export const useDeploy = () => useGatewayMutation(deployApi);
export const useAllowFunction = () => useGatewayMutation(allowFunctionApi);
export const usePutRestStage = () => useGatewayMutation(putRestStageApi);
export const usePutKey = () => useGatewayMutation(putKeyApi);
export const useDeleteKey = () => useGatewayMutation(deleteKeyApi);
export const usePutPlan = () => useGatewayMutation(putPlanApi);
export const useDeletePlan = () => useGatewayMutation(deletePlanApi);
