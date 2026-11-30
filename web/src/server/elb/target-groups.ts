import "server-only";

import {
  DescribeTargetGroupAttributesCommand,
  DescribeTargetGroupsCommand,
  DescribeTargetHealthCommand,
  paginateDescribeTargetGroups,
  type TargetGroup,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import type { TTarget, TTargetGroup, TTargetGroupDetails, TUse } from "@/features/elb/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { listenersOf } from "./listeners";
import { byName, tagsOf, toPairs } from "./shared";

const toTargetGroup = (g: TargetGroup): TTargetGroup => ({
  arn: g.TargetGroupArn ?? "",
  name: g.TargetGroupName ?? "",
  targetType: g.TargetType ?? "",
  protocol: g.Protocol ?? null,
  port: g.Port ?? null,
  vpcId: g.VpcId || null,
  loadBalancerArns: [...(g.LoadBalancerArns ?? [])].sort(),
  healthCheck: {
    enabled: g.HealthCheckEnabled ?? false,
    protocol: g.HealthCheckProtocol ?? "",
    port: g.HealthCheckPort ?? "",
    path: g.HealthCheckPath || null,
    matcher: g.Matcher?.HttpCode || null,
    interval: g.HealthCheckIntervalSeconds ?? 0,
    timeout: g.HealthCheckTimeoutSeconds ?? 0,
    healthyThreshold: g.HealthyThresholdCount ?? 0,
    unhealthyThreshold: g.UnhealthyThresholdCount ?? 0,
  },
});

async function targetsOf(arn: string): Promise<TTarget[]> {
  const { elb } = await getClients();
  const out = await elb.send(new DescribeTargetHealthCommand({ TargetGroupArn: arn }));
  return (out.TargetHealthDescriptions ?? [])
    .map((t) => ({
      id: t.Target?.Id ?? "",
      port: t.Target?.Port ?? null,
      availabilityZone: t.Target?.AvailabilityZone || null,
      state: t.TargetHealth?.State ?? "",
      reason: t.TargetHealth?.Reason || null,
      description: t.TargetHealth?.Description || null,
    }))
    .sort((a, b) => (a.id === b.id ? (a.port ?? 0) - (b.port ?? 0) : a.id < b.id ? -1 : 1));
}

type TFilter = { vpc?: string; instance?: string };

/** `instance`: only the groups it is registered in. */
export async function listTargetGroups({ vpc, instance }: TFilter): Promise<TTargetGroup[]> {
  const { elb } = await getClients();
  const all = await collect(paginateDescribeTargetGroups({ client: elb }, {}), (p) => p.TargetGroups);
  const inVpc = all.filter((g) => !vpc || g.VpcId === vpc).map(toTargetGroup);
  if (!instance) return byName(inVpc);
  const candidates = inVpc.filter((g) => g.targetType === "instance");
  const targets = await Promise.all(candidates.map((g) => targetsOf(g.arn)));
  return byName(candidates.filter((_, n) => targets[n].some((t) => t.id === instance)));
}

/** The rules that forward to the group, on every load balancer that uses it. */
async function usesOf(group: TTargetGroup): Promise<TUse[]> {
  const perBalancer = await Promise.all(
    group.loadBalancerArns.map(async (loadBalancerArn) =>
      (await listenersOf(loadBalancerArn)).flatMap((l) =>
        l.rules.flatMap((r) =>
          r.actions
            .flatMap((a) => a.targetGroups)
            .filter((g) => g.arn === group.arn)
            .map((g) => ({ loadBalancerArn, listenerArn: l.arn, protocol: l.protocol, port: l.port, priority: r.priority, weight: g.weight })),
        ),
      ),
    ),
  );
  return perBalancer.flat();
}

export async function getTargetGroup(arn: string): Promise<TTargetGroupDetails> {
  const { elb } = await getClients();
  const found = (await elb.send(new DescribeTargetGroupsCommand({ TargetGroupArns: [arn] }))).TargetGroups?.[0];
  if (!found) throw new ApiError(404, "TARGET_GROUP_NOT_FOUND", "The target group does not exist");
  const group = toTargetGroup(found);
  const [targets, usedBy, attributes, tags] = await Promise.all([
    targetsOf(arn),
    usesOf(group),
    elb.send(new DescribeTargetGroupAttributesCommand({ TargetGroupArn: arn })),
    tagsOf(arn),
  ]);
  return { ...group, targets, usedBy, attributes: toPairs(attributes.Attributes), tags };
}
