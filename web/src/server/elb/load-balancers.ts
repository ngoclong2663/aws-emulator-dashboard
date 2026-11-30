import "server-only";

import {
  DescribeLoadBalancerAttributesCommand,
  DescribeLoadBalancersCommand,
  paginateDescribeLoadBalancers,
  type LoadBalancer,
} from "@aws-sdk/client-elastic-load-balancing-v2";

import type { TLoadBalancer, TLoadBalancerDetails } from "@/features/elb/types";
import { getClients } from "@/server/emulator/clients";
import { ApiError } from "@/server/http/api-error";
import { collect } from "@/server/vpc/shared";

import { listenersOf } from "./listeners";
import { byName, tagsOf, toPairs } from "./shared";

const toLoadBalancer = (l: LoadBalancer): TLoadBalancer => ({
  arn: l.LoadBalancerArn ?? "",
  name: l.LoadBalancerName ?? "",
  type: l.Type ?? "",
  scheme: l.Scheme ?? "",
  state: l.State?.Code ?? "",
  dnsName: l.DNSName ?? "",
  vpcId: l.VpcId ?? "",
  createdAt: l.CreatedTime?.toISOString() ?? null,
  zones: (l.AvailabilityZones ?? [])
    .map((z) => ({ name: z.ZoneName ?? "", subnetId: z.SubnetId ?? "" }))
    .sort((a, b) => (a.name + a.subnetId < b.name + b.subnetId ? -1 : 1)),
  securityGroupIds: [...(l.SecurityGroups ?? [])].sort(),
});

/** The API has no VPC filter, so every load balancer is read. */
export async function listLoadBalancers(vpcId?: string): Promise<TLoadBalancer[]> {
  const { elb } = await getClients();
  const all = await collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers);
  return byName(all.filter((l) => !vpcId || l.VpcId === vpcId).map(toLoadBalancer));
}

export async function findLoadBalancer(arn: string): Promise<LoadBalancer> {
  const { elb } = await getClients();
  const found = (await elb.send(new DescribeLoadBalancersCommand({ LoadBalancerArns: [arn] }))).LoadBalancers?.[0];
  if (!found) throw new ApiError(404, "LOAD_BALANCER_NOT_FOUND", "The load balancer does not exist");
  return found;
}

export async function getLoadBalancer(arn: string): Promise<TLoadBalancerDetails> {
  const { elb } = await getClients();
  const found = await findLoadBalancer(arn);
  const [listeners, attributes, tags] = await Promise.all([
    listenersOf(arn),
    elb.send(new DescribeLoadBalancerAttributesCommand({ LoadBalancerArn: arn })),
    tagsOf(arn),
  ]);
  const pairs = toPairs(attributes.Attributes);
  return {
    ...toLoadBalancer(found),
    deletionProtection: pairs.some((p) => p.key === "deletion_protection.enabled" && p.value === "true"),
    listeners,
    attributes: pairs,
    tags,
  };
}
