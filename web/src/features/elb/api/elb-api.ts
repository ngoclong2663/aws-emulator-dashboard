import { apiClient } from "@/lib/api-client";

import type { TLoadBalancer, TLoadBalancerDetails, TTargetGroup, TTargetGroupDetails } from "../types";

export const fetchLoadBalancers = () => apiClient.get<{ loadBalancers: TLoadBalancer[] }>("/elb/load-balancers");
export const fetchLoadBalancer = (arn: string) => apiClient.get<TLoadBalancerDetails>("/elb/load-balancers/detail", { arn });
export const fetchTargetGroups = (filter: { vpc?: string; instance?: string }) => apiClient.get<{ targetGroups: TTargetGroup[] }>("/elb/target-groups", filter);
export const fetchTargetGroup = (arn: string) => apiClient.get<TTargetGroupDetails>("/elb/target-groups/detail", { arn });
