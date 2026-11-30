import { apiClient } from "@/lib/api-client";

import type { TCreateGroupBody, TCreateRouteBody, TCreateRuleBody, TCreateSubnetBody, TCreateVpcBody } from "../schemas/vpc-schemas";
import type { TDeleteStep, TDirection, TTopology, TVpcSummary, TZone } from "../types";

type TCreated = { id: string };

export const fetchVpcs = () => apiClient.get<{ vpcs: TVpcSummary[] }>("/vpc/vpcs");
export const fetchZones = () => apiClient.get<{ zones: TZone[] }>("/vpc/availability-zones");
export const fetchTopology = (id: string) => apiClient.get<TTopology>(`/vpc/vpcs/${encodeURIComponent(id)}`);
export const createVpcApi = (body: TCreateVpcBody) => apiClient.post<TCreated>("/vpc/vpcs", body);
export const deleteNextApi = (id: string) => apiClient.post<TDeleteStep>(`/vpc/vpcs/${encodeURIComponent(id)}/delete-next`);

export const createSubnetApi = (vpcId: string, body: TCreateSubnetBody) => apiClient.post<TCreated>(`/vpc/vpcs/${vpcId}/subnets`, body);
export const deleteSubnetApi = (id: string) => apiClient.delete<void>(`/vpc/subnets/${id}`);
export const setRouteTableApi = (subnetId: string, routeTableId: string | null) =>
  apiClient.put<void>(`/vpc/subnets/${subnetId}/route-table`, { routeTableId });

export const createRouteTableApi = (vpcId: string, name: string) => apiClient.post<TCreated>(`/vpc/vpcs/${vpcId}/route-tables`, { name });
export const deleteRouteTableApi = (id: string) => apiClient.delete<void>(`/vpc/route-tables/${id}`);
export const createRouteApi = (id: string, body: TCreateRouteBody) => apiClient.post<void>(`/vpc/route-tables/${id}/routes`, body);
export const deleteRouteApi = (id: string, destination: string) => apiClient.delete<void>(`/vpc/route-tables/${id}/routes`, { query: { destination } });
export const createInternetGatewayApi = (vpcId: string, name: string) => apiClient.post<TCreated>(`/vpc/vpcs/${vpcId}/internet-gateway`, { name });

export const createGroupApi = (vpcId: string, body: TCreateGroupBody) => apiClient.post<TCreated>(`/vpc/vpcs/${vpcId}/security-groups`, body);
export const deleteGroupApi = (id: string) => apiClient.delete<void>(`/vpc/security-groups/${id}`);
export const createRuleApi = (groupId: string, body: TCreateRuleBody) => apiClient.post<TCreated>(`/vpc/security-groups/${groupId}/rules`, body);
export const deleteRuleApi = (groupId: string, ruleId: string, direction: TDirection) =>
  apiClient.delete<void>(`/vpc/security-groups/${groupId}/rules/${ruleId}`, { query: { direction } });
