import { apiClient } from "@/lib/api-client";

import type { TCreateListenerBody, TCreateLoadBalancerBody, TCreateTargetGroupBody, THealthCheckBody, TTargetsBody, TUpdateListenerBody } from "../schemas/elb-schemas";
import type { TCreateRuleBody, TUpdateRuleBody } from "../schemas/rule-schemas";
import type { TLoadBalancer, TLoadBalancerDetails, TTargetGroup, TTargetGroupDetails } from "../types";

export const fetchLoadBalancers = () => apiClient.get<{ loadBalancers: TLoadBalancer[] }>("/elb/load-balancers");
export const fetchLoadBalancer = (arn: string) => apiClient.get<TLoadBalancerDetails>("/elb/load-balancers/detail", { arn });
export const fetchTargetGroups = (filter: { vpc?: string; instance?: string }) => apiClient.get<{ targetGroups: TTargetGroup[] }>("/elb/target-groups", filter);
export const fetchTargetGroup = (arn: string) => apiClient.get<TTargetGroupDetails>("/elb/target-groups/detail", { arn });

const query = (path: string, arn: string) => `${path}?arn=${encodeURIComponent(arn)}`;
export const createLoadBalancerApi = (body: TCreateLoadBalancerBody) => apiClient.post<{ arn: string }>("/elb/load-balancers", body);
export const deleteLoadBalancerApi = (arn: string) => apiClient.delete<void>("/elb/load-balancers/detail", { query: { arn } });
export const setProtectionApi = (arn: string, enabled: boolean) => apiClient.put<void>(query("/elb/load-balancers/protection", arn), { enabled });

export const createListenerApi = (body: TCreateListenerBody) => apiClient.post<{ arn: string }>("/elb/listeners", body);
export const updateListenerApi = (arn: string, body: TUpdateListenerBody) => apiClient.put<void>(query("/elb/listeners", arn), body);
export const deleteListenerApi = (arn: string) => apiClient.delete<void>("/elb/listeners", { query: { arn } });

export const createTargetGroupApi = (body: TCreateTargetGroupBody) => apiClient.post<{ arn: string }>("/elb/target-groups", body);
export const updateHealthCheckApi = (arn: string, body: THealthCheckBody) => apiClient.put<void>(query("/elb/target-groups/detail", arn), body);
export const deleteTargetGroupApi = (arn: string) => apiClient.delete<void>("/elb/target-groups/detail", { query: { arn } });
export const registerTargetsApi = (arn: string, body: TTargetsBody) => apiClient.post<void>(query("/elb/target-groups/targets", arn), body);
export const deregisterTargetsApi = (arn: string, body: TTargetsBody) =>
  apiClient.delete<void>("/elb/target-groups/targets", { query: { arn }, body });

export const createRuleApi = (body: TCreateRuleBody) => apiClient.post<{ arn: string }>("/elb/rules", body);
export const updateRuleApi = (arn: string, body: TUpdateRuleBody) => apiClient.put<void>(query("/elb/rules", arn), body);
export const deleteRuleApi = (arn: string) => apiClient.delete<void>("/elb/rules", { query: { arn } });
export const setOrderApi = (listener: string, order: string[]) => apiClient.put<void>(`/elb/rules/priorities?listener=${encodeURIComponent(listener)}`, { order });
