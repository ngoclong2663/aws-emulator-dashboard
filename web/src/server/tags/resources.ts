import "server-only";

import { paginateDescribeInstances, paginateDescribeInternetGateways, paginateDescribeRouteTables, paginateDescribeSecurityGroups, paginateDescribeSubnets } from "@aws-sdk/client-ec2";
import { paginateDescribeLoadBalancers, paginateDescribeTargetGroups } from "@aws-sdk/client-elastic-load-balancing-v2";
import { ListRolesCommand, ListRoleTagsCommand } from "@aws-sdk/client-iam";
import { paginateDescribeDBClusters, paginateDescribeDBInstances } from "@aws-sdk/client-rds";
import { paginateGetResources } from "@aws-sdk/client-resource-groups-tagging-api";

import type { TTaggedResource, TTagSummary } from "@/features/tags/types";
import { getClients } from "@/server/emulator/clients";
import { cacheClusters, replicationGroups, serverlessCaches, tagsOf } from "@/server/elasticache/shared";
import { collect as collectIam } from "@/server/iam/paginate";
import { collect } from "@/server/vpc/shared";

import { byServiceTypeName, hasTag, nameOf, parseArn, summarize, type TTags } from "./rules";

type TFound = { arn: string; tags: TTags; vpcId?: string | null };

const toTags = (list: { Key?: string; Value?: string }[] | undefined): TTags => Object.fromEntries((list ?? []).map((t) => [t.Key ?? "", t.Value ?? ""]));

/** What the Resource Groups Tagging API returns: only resources with at least one tag. */
async function fromTaggingApi(): Promise<TFound[]> {
  const { tagging: client } = await getClients();
  const all = await collect(paginateGetResources({ client }, { ResourcesPerPage: 100 }), (p) => p.ResourceTagMappingList);
  return all.map((m) => ({ arn: m.ResourceARN ?? "", tags: toTags(m.Tags) }));
}

/** The emulator's tagging API leaves out RDS, ElastiCache and IAM, which have tags (measured): read from each service. */
async function fromRds(): Promise<TFound[]> {
  const { rds: client } = await getClients();
  const [instances, clusters] = await Promise.all([
    collect(paginateDescribeDBInstances({ client }, {}), (p) => p.DBInstances),
    collect(paginateDescribeDBClusters({ client }, {}), (p) => p.DBClusters),
  ]);
  return [
    ...instances.map((i) => ({ arn: i.DBInstanceArn ?? "", tags: toTags(i.TagList), vpcId: i.DBSubnetGroup?.VpcId ?? null })),
    ...clusters.map((c) => ({ arn: c.DBClusterArn ?? "", tags: toTags(c.TagList) })),
  ];
}

async function fromElastiCache(): Promise<TFound[]> {
  const [groups, clusters, serverless] = await Promise.all([replicationGroups(), cacheClusters(), serverlessCaches()]);
  // A group's nodes are clusters too: only those outside a group are caches of their own.
  const arns = [...groups.map((g) => g.ARN), ...clusters.filter((c) => !c.ReplicationGroupId).map((c) => c.ARN), ...serverless.map((s) => s.ARN)].filter((a): a is string => Boolean(a));
  return Promise.all(arns.map(async (arn) => ({ arn, tags: Object.fromEntries((await tagsOf(arn)).map((t) => [t.key, t.value])) })));
}

async function fromIam(): Promise<TFound[]> {
  const { iam } = await getClients();
  const roles = await collectIam((Marker) => iam.send(new ListRolesCommand({ Marker })), (p) => p.Roles);
  return Promise.all(
    roles.map(async (r) => ({
      arn: r.Arn ?? "",
      tags: toTags(await collectIam((Marker) => iam.send(new ListRoleTagsCommand({ RoleName: r.RoleName, Marker })), (p) => p.Tags)),
    })),
  );
}

/** Every tagged resource, once each. */
async function everything(): Promise<TFound[]> {
  const lists = await Promise.all([fromTaggingApi(), fromRds(), fromElastiCache(), fromIam()]);
  const byArn = new Map<string, TFound>();
  for (const found of lists.flat()) {
    if (!found.arn || Object.keys(found.tags).length === 0) continue;
    byArn.set(found.arn, { ...byArn.get(found.arn), ...found });
  }
  return [...byArn.values()];
}

type TExtra = { vpcId?: string; name?: string };

/** The VPC of the network resources, instances and load balancers among these, and security groups' names, read once per kind. */
async function extrasOf(found: TFound[]): Promise<Map<string, TExtra>> {
  const { ec2, elb } = await getClients();
  const ids = new Set(found.map((f) => parseArn(f.arn).id));
  const types = new Set(found.map((f) => `${parseArn(f.arn).service}:${parseArn(f.arn).type}`));
  const extra = new Map<string, TExtra>();
  const put = (id: string | undefined, vpcId: string | undefined, name?: string) => {
    if (id && ids.has(id)) extra.set(id, { vpcId: vpcId || undefined, name: name || undefined });
  };
  const work: Promise<void>[] = [];
  if (types.has("ec2:subnet")) work.push(collect(paginateDescribeSubnets({ client: ec2 }, {}), (p) => p.Subnets).then((all) => all.forEach((s) => put(s.SubnetId, s.VpcId))));
  if (types.has("ec2:security-group")) work.push(collect(paginateDescribeSecurityGroups({ client: ec2 }, {}), (p) => p.SecurityGroups).then((all) => all.forEach((g) => put(g.GroupId, g.VpcId, g.GroupName))));
  if (types.has("ec2:route-table")) work.push(collect(paginateDescribeRouteTables({ client: ec2 }, {}), (p) => p.RouteTables).then((all) => all.forEach((t) => put(t.RouteTableId, t.VpcId))));
  if (types.has("ec2:internet-gateway"))
    work.push(collect(paginateDescribeInternetGateways({ client: ec2 }, {}), (p) => p.InternetGateways).then((all) => all.forEach((g) => put(g.InternetGatewayId, g.Attachments?.[0]?.VpcId))));
  if (types.has("ec2:instance"))
    work.push(collect(paginateDescribeInstances({ client: ec2 }, {}), (p) => p.Reservations).then((all) => all.flatMap((r) => r.Instances ?? []).forEach((i) => put(i.InstanceId, i.VpcId))));
  if (types.has("elasticloadbalancing:loadbalancer"))
    work.push(collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers).then((all) => all.forEach((l) => put(parseArn(l.LoadBalancerArn ?? "").id, l.VpcId))));
  if (types.has("elasticloadbalancing:targetgroup"))
    work.push(collect(paginateDescribeTargetGroups({ client: elb }, {}), (p) => p.TargetGroups).then((all) => all.forEach((t) => put(parseArn(t.TargetGroupArn ?? "").id, t.VpcId))));
  await Promise.all(work);
  return extra;
}

export async function listTags(): Promise<TTagSummary[]> {
  return summarize(await everything());
}

/** The resources with this tag (any value when `value` is undefined), sorted by service, type and name. */
export async function listTaggedResources(key: string, value: string | undefined): Promise<TTaggedResource[]> {
  const found = (await everything()).filter((f) => hasTag(f.tags, key, value));
  const extras = await extrasOf(found);
  return found
    .map((f) => {
      const parts = parseArn(f.arn);
      const extra = extras.get(parts.id) ?? {};
      const vpcId = parts.service === "ec2" && parts.type === "vpc" ? parts.id : (f.vpcId ?? extra.vpcId ?? null);
      const tags = Object.fromEntries(Object.entries(f.tags).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
      return { arn: f.arn, ...parts, name: nameOf(parts, f.tags, extra.name), vpcId, tags };
    })
    .sort(byServiceTypeName);
}
