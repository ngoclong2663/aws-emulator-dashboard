import "server-only";

import { GetRestApisCommand } from "@aws-sdk/client-api-gateway";
import { GetApisCommand } from "@aws-sdk/client-apigatewayv2";
import { paginateDescribeAutoScalingGroups } from "@aws-sdk/client-auto-scaling";
import { DescribeTrailsCommand, ListTagsCommand as ListTrailTags } from "@aws-sdk/client-cloudtrail";
import { DescribeIdentityPoolCommand, ListIdentityPoolsCommand } from "@aws-sdk/client-cognito-identity";
import { DescribeUserPoolCommand, ListUserPoolsCommand } from "@aws-sdk/client-cognito-identity-provider";
import { ListTagsForResourceCommand as ListDistributionTags, paginateListDistributions } from "@aws-sdk/client-cloudfront";
import {
  paginateDescribeInstances,
  paginateDescribeInternetGateways,
  paginateDescribeNatGateways,
  paginateDescribeRouteTables,
  paginateDescribeSecurityGroups,
  paginateDescribeSubnets,
} from "@aws-sdk/client-ec2";
import { paginateDescribeFileSystems, paginateDescribeMountTargets } from "@aws-sdk/client-efs";
import { paginateDescribeLoadBalancers, paginateDescribeTargetGroups } from "@aws-sdk/client-elastic-load-balancing-v2";
import { ListRolesCommand, ListRoleTagsCommand } from "@aws-sdk/client-iam";
import { ListTagsForStreamCommand, paginateListStreams, type Tag as StreamTag } from "@aws-sdk/client-kinesis";
import { DescribeKeyCommand } from "@aws-sdk/client-kms";
import { paginateDescribeDBClusters, paginateDescribeDBInstances } from "@aws-sdk/client-rds";
import { paginateGetResources } from "@aws-sdk/client-resource-groups-tagging-api";
import { GetCallerIdentityCommand } from "@aws-sdk/client-sts";
import { ListTagsForResourcesCommand, paginateListHostedZones } from "@aws-sdk/client-route-53";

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

/**
 * The emulator's tagging API leaves out Auto Scaling groups, CloudFront distributions, Route 53
 * hosted zones and HTTP APIs, which have tags (measured): read from each service too.
 */
async function fromAutoScaling(): Promise<TFound[]> {
  const { autoscaling: client } = await getClients();
  const groups = await collect(paginateDescribeAutoScalingGroups({ client }, {}), (p) => p.AutoScalingGroups);
  return groups.map((g) => ({ arn: g.AutoScalingGroupARN ?? "", tags: toTags(g.Tags) }));
}

async function fromCloudFront(): Promise<TFound[]> {
  const { cloudfront: client } = await getClients();
  const all = await collect(paginateListDistributions({ client }, {}), (p) => p.DistributionList?.Items);
  return Promise.all(all.map(async (d) => ({ arn: d.ARN ?? "", tags: toTags((await client.send(new ListDistributionTags({ Resource: d.ARN }))).Tags?.Items) })));
}

async function fromRoute53(): Promise<TFound[]> {
  const { route53: client } = await getClients();
  const zones = await collect(paginateListHostedZones({ client }, {}), (p) => p.HostedZones);
  const ids = zones.map((z) => (z.Id ?? "").replace("/hostedzone/", ""));
  const tags = new Map<string, TTags>();
  // At most 10 a call.
  for (let i = 0; i < ids.length; i += 10) {
    const out = await client.send(new ListTagsForResourcesCommand({ ResourceType: "hostedzone", ResourceIds: ids.slice(i, i + 10) }));
    for (const set of out.ResourceTagSets ?? []) tags.set(set.ResourceId ?? "", toTags(set.Tags));
  }
  return ids.map((id) => ({ arn: `arn:aws:route53:::hostedzone/${id}`, tags: tags.get(id) ?? {} }));
}

async function fromApiGateway(): Promise<TFound[]> {
  const { apigateway: client, restapi, config } = await getClients();
  const apis = [];
  let NextToken: string | undefined;
  do {
    const out = await client.send(new GetApisCommand({ NextToken }));
    apis.push(...(out.Items ?? []));
    NextToken = out.NextToken;
  } while (NextToken);
  const rest = [];
  let position: string | undefined;
  do {
    const out = await restapi.send(new GetRestApisCommand({ position, limit: 500 }));
    rest.push(...(out.items ?? []));
    position = out.position;
  } while (position);
  return [
    ...apis.map((a) => ({ arn: `arn:aws:apigateway:${config.region}::/apis/${a.ApiId}`, tags: a.Tags ?? {} })),
    ...rest.map((a) => ({ arn: `arn:aws:apigateway:${config.region}::/restapis/${a.id}`, tags: a.tags ?? {} })),
  ];
}

/** The emulator's tagging API leaves out Cognito's user pools and identity pools, which have tags (measured): read them from Cognito. */
async function fromCognito(): Promise<TFound[]> {
  const { cognito, identity, sts, config } = await getClients();
  const pools = [];
  let NextToken: string | undefined;
  do {
    const out = await cognito.send(new ListUserPoolsCommand({ MaxResults: 60, NextToken }));
    pools.push(...(out.UserPools ?? []));
    NextToken = out.NextToken;
  } while (NextToken);
  const ids = [];
  let next: string | undefined;
  do {
    const out = await identity.send(new ListIdentityPoolsCommand({ MaxResults: 60, NextToken: next }));
    ids.push(...(out.IdentityPools ?? []));
    next = out.NextToken;
  } while (next);
  const account = ids.length ? ((await sts.send(new GetCallerIdentityCommand({}))).Account ?? "") : "";
  const [userPools, identityPools] = await Promise.all([
    Promise.all(pools.map(async (p) => (await cognito.send(new DescribeUserPoolCommand({ UserPoolId: p.Id }))).UserPool)),
    Promise.all(ids.map((p) => identity.send(new DescribeIdentityPoolCommand({ IdentityPoolId: p.IdentityPoolId })))),
  ]);
  return [
    ...userPools.map((p) => ({ arn: p?.Arn ?? "", tags: p?.UserPoolTags ?? {} })),
    ...identityPools.map((p) => ({ arn: `arn:aws:cognito-identity:${config.region}:${account}:identitypool/${p.IdentityPoolId}`, tags: p.IdentityPoolTags ?? {} })),
  ];
}

/** The emulator's tagging API leaves out CloudTrail trails, which have tags (measured): read them from CloudTrail, 20 at a time. */
async function fromCloudTrail(): Promise<TFound[]> {
  const { cloudtrail } = await getClients();
  const arns = ((await cloudtrail.send(new DescribeTrailsCommand({ includeShadowTrails: false }))).trailList ?? []).map((t) => t.TrailARN ?? "").filter(Boolean);
  const found: TFound[] = [];
  for (let i = 0; i < arns.length; i += 20) {
    const out = await cloudtrail.send(new ListTrailTags({ ResourceIdList: arns.slice(i, i + 20) }));
    for (const r of out.ResourceTagList ?? []) found.push({ arn: r.ResourceId ?? "", tags: Object.fromEntries((r.TagsList ?? []).map((t) => [t.Key ?? "", t.Value ?? ""])) });
  }
  return found;
}

/** The emulator's tagging API leaves out EFS file systems and Kinesis streams, which have tags (measured): read from each service too. */
async function fromEfs(): Promise<TFound[]> {
  const { efs: client } = await getClients();
  const all = await collect(paginateDescribeFileSystems({ client }, {}), (p) => p.FileSystems);
  return all.map((f) => ({ arn: f.FileSystemArn ?? "", tags: toTags(f.Tags) }));
}

async function fromKinesis(): Promise<TFound[]> {
  const { kinesis: client } = await getClients();
  const streams = await collect(paginateListStreams({ client }, {}), (p) => p.StreamSummaries);
  return Promise.all(
    streams.map(async (s) => {
      // Tags come 50 at a time, after the last key of the page before.
      const tags: StreamTag[] = [];
      for (let more = true; more; ) {
        const out = await client.send(new ListTagsForStreamCommand({ StreamName: s.StreamName, ExclusiveStartTagKey: tags.at(-1)?.Key }));
        tags.push(...(out.Tags ?? []));
        more = Boolean(out.HasMoreTags) && (out.Tags ?? []).length > 0;
      }
      return { arn: s.StreamARN ?? "", tags: toTags(tags) };
    }),
  );
}

/** Every tagged resource, once each. */
async function everything(): Promise<TFound[]> {
  const lists = await Promise.all([fromTaggingApi(), fromRds(), fromElastiCache(), fromIam(), fromAutoScaling(), fromCloudFront(), fromRoute53(), fromApiGateway(), fromCognito(), fromCloudTrail(), fromEfs(), fromKinesis()]);
  const byArn = new Map<string, TFound>();
  for (const found of lists.flat()) {
    if (!found.arn || Object.keys(found.tags).length === 0) continue;
    byArn.set(found.arn, { ...byArn.get(found.arn), ...found });
  }
  // EC2 lists a deleted NAT gateway, with its tags, for about an hour (measured): it is gone, and costs nothing.
  const nats = [...byArn.keys()].filter((arn) => parseArn(arn).service === "ec2" && parseArn(arn).type === "natgateway");
  if (nats.length) {
    const { ec2 } = await getClients();
    const all = await collect(paginateDescribeNatGateways({ client: ec2 }, {}), (p) => p.NatGateways);
    const gone = new Set(all.filter((g) => g.State === "deleted" || g.State === "deleting").map((g) => g.NatGatewayId));
    for (const arn of nats) if (gone.has(parseArn(arn).id)) byArn.delete(arn);
  }
  // The tagging API lists a destroyed key, with its tags, for the days it waits to be deleted (measured): it is gone, and costs nothing.
  const keys = [...byArn.keys()].filter((arn) => parseArn(arn).service === "kms" && parseArn(arn).type === "key");
  if (keys.length) {
    const { kms } = await getClients();
    // A key that can't be read for another reason stays: one failing call mustn't empty the list.
    const stateOf = (arn: string) =>
      kms.send(new DescribeKeyCommand({ KeyId: arn })).then(
        (o) => o.KeyMetadata?.KeyState,
        (err: unknown) => ((err as { name?: string })?.name === "NotFoundException" ? "PendingDeletion" : undefined),
      );
    const states = await Promise.all(keys.map(async (arn) => [arn, await stateOf(arn)] as const));
    for (const [arn, state] of states) if (state === "PendingDeletion" || state === "PendingReplicaDeletion") byArn.delete(arn);
  }
  return [...byArn.values()];
}

type TExtra = { vpcId?: string; name?: string };

/** The VPC of the network resources, instances and load balancers among these, and security groups' names, read once per kind. */
async function extrasOf(found: TFound[]): Promise<Map<string, TExtra>> {
  const { ec2, elb, efs } = await getClients();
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
  // A file system is in the VPC of its mount targets.
  if (types.has("elasticfilesystem:file-system"))
    work.push(
      Promise.all(
        found
          .map((f) => parseArn(f.arn))
          .filter((p) => p.service === "elasticfilesystem" && p.type === "file-system")
          .map((p) => collect(paginateDescribeMountTargets({ client: efs }, { FileSystemId: p.id }), (o) => o.MountTargets).then((all) => put(p.id, all[0]?.VpcId))),
      ).then(() => undefined),
    );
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
