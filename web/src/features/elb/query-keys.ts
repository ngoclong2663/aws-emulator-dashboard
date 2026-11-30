export const elbKeys = {
  all: ["elb"] as const,
  loadBalancers: () => [...elbKeys.all, "load-balancers"] as const,
  loadBalancer: (arn: string) => [...elbKeys.all, "load-balancer", arn] as const,
  targetGroups: (filter: { vpc?: string; instance?: string }) => [...elbKeys.all, "target-groups", filter] as const,
  targetGroup: (arn: string) => [...elbKeys.all, "target-group", arn] as const,
};
