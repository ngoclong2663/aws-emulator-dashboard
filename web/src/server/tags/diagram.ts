import "server-only";

import { GetIntegrationsCommand, GetRoutesCommand } from "@aws-sdk/client-apigatewayv2";
import { paginateDescribeAutoScalingGroups } from "@aws-sdk/client-auto-scaling";
import { paginateListDistributions } from "@aws-sdk/client-cloudfront";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import {
  DescribeLaunchTemplateVersionsCommand,
  paginateDescribeInstances,
  paginateDescribeNatGateways,
  paginateDescribeRouteTables,
  paginateDescribeSecurityGroups,
  paginateDescribeSubnets,
  type IpPermission,
} from "@aws-sdk/client-ec2";
import { DescribeMountTargetSecurityGroupsCommand, paginateDescribeFileSystems, paginateDescribeMountTargets } from "@aws-sdk/client-efs";
import { DescribeTargetHealthCommand, paginateDescribeListeners, paginateDescribeLoadBalancers, paginateDescribeRules, type Action } from "@aws-sdk/client-elastic-load-balancing-v2";
import { DescribeStreamSummaryCommand } from "@aws-sdk/client-kinesis";
import { paginateListAliases } from "@aws-sdk/client-kms";
import { paginateListEventSourceMappings, paginateListFunctions } from "@aws-sdk/client-lambda";
import { paginateDescribeDBClusters, paginateDescribeDBInstances, paginateDescribeDBSubnetGroups } from "@aws-sdk/client-rds";
import { ListResourceRecordSetsCommand, type ResourceRecordSet, type Route53Client } from "@aws-sdk/client-route-53";
import { GetBucketEncryptionCommand } from "@aws-sdk/client-s3";
import { paginateListSecrets } from "@aws-sdk/client-secrets-manager";
import { paginateListSubscriptionsByTopic } from "@aws-sdk/client-sns";
import { GetQueueAttributesCommand, GetQueueUrlCommand } from "@aws-sdk/client-sqs";

import type { TDiagramLink, TDiagramLinkKind, TDiagramNode, TTagDiagram } from "@/features/tags/types";
import { getClients } from "@/server/emulator/clients";
import { cacheClusters, replicationGroups, serverlessCaches, subnetGroups } from "@/server/elasticache/shared";
import { targetsOf } from "@/server/events/shared";
import { collect } from "@/server/vpc/shared";

import { listTaggedResources } from "./resources";
import { order, parseArn } from "./rules";

/** Where a resource sits: its subnets and security groups. */
type TPlace = { subnetIds: string[]; groupIds: string[] };

const keyOf = (service: string, type: string, id: string) => `${service}|${type}|${id}`;
const sorted = (list: (string | undefined)[]) => [...new Set(list.filter((s): s is string => Boolean(s)))].sort(order);

/** A security group rule as a label: "TCP 5432", "TCP 80-90", "All traffic". */
export function permissionLabel(p: IpPermission): string {
  const protocol = p.IpProtocol ?? "";
  if (protocol === "-1") return "All traffic";
  const name = protocol.toUpperCase();
  if (p.FromPort === undefined || p.FromPort === -1) return name;
  return p.FromPort === p.ToPort || p.ToPort === undefined ? `${name} ${p.FromPort}` : `${name} ${p.FromPort}-${p.ToPort}`;
}

/** A DNS name as an alias or origin names it: lowercase, without the final dot or the dualstack. prefix. */
export const plainDns = (name: string | undefined) =>
  (name ?? "")
    .toLowerCase()
    .replace(/\.$/u, "")
    .replace(/^dualstack\./u, "");

/** The bucket an S3 origin's domain names: <bucket>.s3.<region>.amazonaws.com or <bucket>.s3.amazonaws.com. */
export const bucketOfDomain = (domain: string) => /^(.+)\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/u.exec(plainDns(domain))?.[1] ?? null;

/** The function an integration calls: its invoke ARN (…:lambda:path/2015-03-31/functions/<arn>/invocations) or the function's ARN. */
export const functionOfUri = (uri: string | undefined) => (uri ? (/functions\/(arn:[^/]+)\/invocations/u.exec(uri)?.[1] ?? uri) : undefined);

/** Every record of a hosted zone, page by page (Route 53 pages by the next record's name, type and set). */
export async function recordsOf(client: Route53Client, zoneId: string): Promise<ResourceRecordSet[]> {
  const all: ResourceRecordSet[] = [];
  let next: { StartRecordName?: string; StartRecordType?: ResourceRecordSet["Type"]; StartRecordIdentifier?: string } = {};
  for (;;) {
    const out = await client.send(new ListResourceRecordSetsCommand({ HostedZoneId: zoneId, ...next }));
    all.push(...(out.ResourceRecordSets ?? []));
    if (!out.IsTruncated) return all;
    next = { StartRecordName: out.NextRecordName, StartRecordType: out.NextRecordType, StartRecordIdentifier: out.NextRecordIdentifier };
  }
}

/** The target groups an action forwards to. */
export const forwardsTo = (actions: Action[] | undefined) =>
  (actions ?? []).flatMap((a) => (a.Type === "forward" ? [a.TargetGroupArn, ...(a.ForwardConfig?.TargetGroups ?? []).map((t) => t.TargetGroupArn)] : []));

/** The tagged resources with where they sit and how they link: subnets, listeners, targets, triggers, rules, security group rules. */
export async function tagDiagram(key: string, value: string | undefined): Promise<TTagDiagram> {
  const resources = await listTaggedResources(key, value);
  const byKey = new Map(resources.map((r) => [keyOf(r.service, r.type, r.id), r.arn]));
  const nodeOf = (service: string, type: string, id: string | undefined) => (id ? byKey.get(keyOf(service, type, id)) : undefined);
  const nodeOfArn = (arn: string | undefined) => {
    if (!arn) return undefined;
    const p = parseArn(arn);
    return nodeOf(p.service, p.type, p.id);
  };
  const ofType = (service: string, type: string) => resources.filter((r) => r.service === service && r.type === type);
  const has = (service: string, ...types: string[]) => types.some((t) => ofType(service, t).length > 0);

  const places = new Map<string, TPlace>();
  const place = (arn: string | undefined, subnetIds: (string | undefined)[], groupIds: (string | undefined)[]) => {
    if (arn) places.set(arn, { subnetIds: sorted(subnetIds), groupIds: sorted(groupIds) });
  };
  const subnets = new Map<string, { zone: string | null; public: boolean }>();
  const links: TDiagramLink[] = [];
  const link = (from: string | undefined, to: string | undefined, kind: TDiagramLinkKind, label = "") => {
    if (from && to && from !== to) links.push({ from, to, kind, label });
  };

  const { ec2, elb, rds, lambda, autoscaling, sns, cloudfront, route53, apigateway, efs, kinesis, kms, s3, sqs, dynamodb, secrets } = await getClients();
  const work: Promise<unknown>[] = [];

  if (has("ec2", "subnet"))
    work.push(
      (async () => {
        const [all, tables] = await Promise.all([
          collect(paginateDescribeSubnets({ client: ec2 }, {}), (p) => p.Subnets),
          collect(paginateDescribeRouteTables({ client: ec2 }, {}), (p) => p.RouteTables),
        ]);
        const toInternet = (t: (typeof tables)[number]) => (t.Routes ?? []).some((r) => r.GatewayId?.startsWith("igw-"));
        for (const s of all) {
          // A subnet without a table of its own uses its VPC's main table.
          const table =
            tables.find((t) => t.Associations?.some((a) => a.SubnetId === s.SubnetId)) ?? tables.find((t) => t.VpcId === s.VpcId && t.Associations?.some((a) => a.Main));
          if (s.SubnetId) subnets.set(s.SubnetId, { zone: s.AvailabilityZone ?? null, public: table ? toInternet(table) : false });
        }
      })(),
    );

  if (has("ec2", "instance"))
    work.push(
      collect(paginateDescribeInstances({ client: ec2 }, {}), (p) => p.Reservations).then((all) =>
        all.flatMap((r) => r.Instances ?? []).forEach((i) => place(nodeOf("ec2", "instance", i.InstanceId), [i.SubnetId], (i.SecurityGroups ?? []).map((g) => g.GroupId))),
      ),
    );

  if (has("elasticloadbalancing", "loadbalancer"))
    work.push(
      (async () => {
        const all = await collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers);
        await Promise.all(
          all.map(async (lb) => {
            const from = nodeOfArn(lb.LoadBalancerArn);
            if (!from) return;
            place(from, (lb.AvailabilityZones ?? []).map((z) => z.SubnetId), lb.SecurityGroups ?? []);
            const listeners = await collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: lb.LoadBalancerArn }), (p) => p.Listeners);
            await Promise.all(
              listeners.map(async (l) => {
                const rules = await collect(paginateDescribeRules({ client: elb }, { ListenerArn: l.ListenerArn }), (p) => p.Rules);
                const label = l.Port ? `${l.Protocol ?? ""} :${l.Port}`.trim() : (l.Protocol ?? "");
                for (const tg of [...forwardsTo(l.DefaultActions), ...rules.flatMap((r) => forwardsTo(r.Actions))]) link(from, nodeOfArn(tg), "listener", label);
              }),
            );
          }),
        );
      })(),
    );

  if (has("elasticloadbalancing", "targetgroup"))
    work.push(
      Promise.all(
        ofType("elasticloadbalancing", "targetgroup").map(async (tg) => {
          const out = await elb.send(new DescribeTargetHealthCommand({ TargetGroupArn: tg.arn }));
          for (const t of out.TargetHealthDescriptions ?? []) {
            const id = t.Target?.Id ?? "";
            link(tg.arn, id.startsWith("arn:") ? nodeOfArn(id) : nodeOf("ec2", "instance", id), "target", t.Target?.Port ? `port ${t.Target.Port}` : "");
          }
        }),
      ),
    );

  if (has("rds", "db", "cluster"))
    work.push(
      (async () => {
        const [instances, clusters, groups] = await Promise.all([
          collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances),
          collect(paginateDescribeDBClusters({ client: rds }, {}), (p) => p.DBClusters),
          collect(paginateDescribeDBSubnetGroups({ client: rds }, {}), (p) => p.DBSubnetGroups),
        ]);
        const subnetsOf = (name: string | undefined) => (groups.find((g) => g.DBSubnetGroupName === name)?.Subnets ?? []).map((s) => s.SubnetIdentifier);
        for (const i of instances)
          place(nodeOfArn(i.DBInstanceArn), subnetsOf(i.DBSubnetGroup?.DBSubnetGroupName), (i.VpcSecurityGroups ?? []).map((g) => g.VpcSecurityGroupId));
        for (const c of clusters) place(nodeOfArn(c.DBClusterArn), subnetsOf(c.DBSubnetGroup), (c.VpcSecurityGroups ?? []).map((g) => g.VpcSecurityGroupId));
      })(),
    );

  if (has("elasticache", "replicationgroup", "cluster", "serverlesscache"))
    work.push(
      (async () => {
        const [groups, clusters, serverless, subnetGroupList] = await Promise.all([replicationGroups(), cacheClusters(), serverlessCaches(), subnetGroups()]);
        const subnetsOf = (name: string | undefined) => (subnetGroupList.find((g) => g.CacheSubnetGroupName === name)?.Subnets ?? []).map((s) => s.SubnetIdentifier);
        const network = (list: typeof clusters) => ({
          subnetIds: list.flatMap((c) => subnetsOf(c.CacheSubnetGroupName)),
          groupIds: list.flatMap((c) => (c.SecurityGroups ?? []).map((g) => g.SecurityGroupId)),
        });
        for (const g of groups) {
          const n = network(clusters.filter((c) => c.ReplicationGroupId === g.ReplicationGroupId));
          place(nodeOfArn(g.ARN), n.subnetIds, n.groupIds);
        }
        for (const c of clusters.filter((c) => !c.ReplicationGroupId)) {
          const n = network([c]);
          place(nodeOfArn(c.ARN), n.subnetIds, n.groupIds);
        }
        for (const s of serverless) place(nodeOfArn(s.ARN), s.SubnetIds ?? [], s.SecurityGroupIds ?? []);
      })(),
    );

  if (has("lambda", "function"))
    work.push(
      collect(paginateListFunctions({ client: lambda }, {}), (p) => p.Functions).then((all) =>
        all.forEach((f) => {
          if (f.VpcConfig?.SubnetIds?.length) place(nodeOfArn(f.FunctionArn), f.VpcConfig.SubnetIds, f.VpcConfig.SecurityGroupIds ?? []);
        }),
      ),
      collect(paginateListEventSourceMappings({ client: lambda }, {}), (p) => p.EventSourceMappings).then((all) =>
        all.forEach((m) => link(nodeOfArn(m.EventSourceArn), nodeOfArn(m.FunctionArn), "trigger")),
      ),
    );

  if (has("events", "rule"))
    work.push(
      Promise.all(
        ofType("events", "rule").map(async (rule) => {
          // rule/name is on the default bus, rule/bus/name on a bus of its own.
          const cut = rule.id.lastIndexOf("/");
          const bus = cut === -1 ? "default" : rule.id.slice(0, cut);
          link(nodeOf("events", "event-bus", bus), rule.arn, "rule");
          for (const t of await targetsOf(bus, rule.id.slice(cut + 1))) link(rule.arn, nodeOfArn(t.Arn), "target");
        }),
      ),
    );

  if (has("ec2", "natgateway"))
    work.push(
      collect(paginateDescribeNatGateways({ client: ec2 }, {}), (p) => p.NatGateways).then((all) => all.forEach((g) => place(nodeOf("ec2", "natgateway", g.NatGatewayId), [g.SubnetId], []))),
    );

  if (has("autoscaling", "auto-scaling-group"))
    work.push(
      (async () => {
        const all = await collect(paginateDescribeAutoScalingGroups({ client: autoscaling }, {}), (p) => p.AutoScalingGroups);
        await Promise.all(
          all.map(async (g) => {
            const from = nodeOf("autoscaling", "auto-scaling-group", g.AutoScalingGroupName);
            if (!from) return;
            // Its instances' security groups are its launch template's.
            const spec = g.LaunchTemplate ?? g.MixedInstancesPolicy?.LaunchTemplate?.LaunchTemplateSpecification;
            const versions = spec?.LaunchTemplateId
              ? ((await ec2.send(new DescribeLaunchTemplateVersionsCommand({ LaunchTemplateId: spec.LaunchTemplateId, Versions: [spec.Version ?? "$Default"] }))).LaunchTemplateVersions ?? [])
              : [];
            const data = versions[0]?.LaunchTemplateData;
            const groups = [...(data?.SecurityGroupIds ?? []), ...(data?.NetworkInterfaces ?? []).flatMap((n) => n.Groups ?? [])];
            place(from, (g.VPCZoneIdentifier ?? "").split(",").map((x) => x.trim()), groups);
            for (const i of g.Instances ?? []) link(from, nodeOf("ec2", "instance", i.InstanceId), "member");
            for (const tg of g.TargetGroupARNs ?? []) link(nodeOfArn(tg), from, "target");
          }),
        );
      })(),
    );

  if (has("sns", "topic"))
    work.push(
      Promise.all(
        ofType("sns", "topic").map(async (t) => {
          for (const sub of await collect(paginateListSubscriptionsByTopic({ client: sns }, { TopicArn: t.arn }), (p) => p.Subscriptions)) link(t.arn, nodeOfArn(sub.Endpoint), "subscription");
        }),
      ),
    );

  // Distributions and alias records name what they point to by DNS name.
  const needsDns = has("cloudfront", "distribution") || has("route53", "hostedzone");
  const dnsNames = needsDns
    ? Promise.all([
        has("cloudfront", "distribution") || has("route53", "hostedzone") ? collect(paginateListDistributions({ client: cloudfront }, {}), (p) => p.DistributionList?.Items) : Promise.resolve([]),
        has("elasticloadbalancing", "loadbalancer") ? collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers) : Promise.resolve([]),
      ])
    : Promise.resolve([[], []] as const);

  if (has("cloudfront", "distribution"))
    work.push(
      dnsNames.then(([distributions, balancers]) => {
        for (const d of distributions) {
          const from = nodeOf("cloudfront", "distribution", d.Id);
          if (!from) continue;
          const origins = d.Origins?.Items ?? [];
          // Labelled with the behaviour that uses the origin: "default", or its path pattern.
          const behaviours: [string | undefined, string][] = [[d.DefaultCacheBehavior?.TargetOriginId, "default"], ...(d.CacheBehaviors?.Items ?? []).map((b): [string | undefined, string] => [b.TargetOriginId, b.PathPattern ?? ""])];
          for (const [id, label] of behaviours) {
            const origin = origins.find((o) => o.Id === id);
            if (!origin) continue;
            const bucket = bucketOfDomain(origin.DomainName ?? "");
            const balancer = balancers.find((b) => plainDns(b.DNSName) === plainDns(origin.DomainName));
            link(from, bucket ? nodeOf("s3", "bucket", bucket) : nodeOfArn(balancer?.LoadBalancerArn), "origin", label);
          }
        }
      }),
    );

  if (has("route53", "hostedzone"))
    work.push(
      dnsNames.then(([distributions, balancers]) =>
        Promise.all(
          ofType("route53", "hostedzone").map(async (zone) => {
            const records = await recordsOf(route53, zone.id);
            for (const r of records) {
              const name = plainDns(r.AliasTarget?.DNSName);
              if (!name) continue;
              const distribution = distributions.find((d) => plainDns(d.DomainName) === name);
              const balancer = balancers.find((b) => plainDns(b.DNSName) === name);
              // Labelled with the routing: "primary" or "secondary" (failover), "weighted", or nothing (simple).
              const label = r.Failover ? r.Failover.toLowerCase() : r.Weight !== undefined ? "weighted" : "";
              link(zone.arn, distribution ? nodeOf("cloudfront", "distribution", distribution.Id) : nodeOfArn(balancer?.LoadBalancerArn), "alias", label);
            }
          }),
        ),
      ),
    );

  if (has("apigateway", "api"))
    work.push(
      Promise.all(
        ofType("apigateway", "api").map(async (api) => {
          const [integrations, routes] = await Promise.all([
            apigateway.send(new GetIntegrationsCommand({ ApiId: api.id })).then((o) => o.Items ?? []),
            apigateway.send(new GetRoutesCommand({ ApiId: api.id })).then((o) => o.Items ?? []),
          ]);
          // Labelled with the route key ("$default", "ANY /orders").
          for (const r of routes) {
            const integration = integrations.find((i) => i.IntegrationId === (r.Target ?? "").replace(/^integrations\//u, ""));
            link(api.arn, nodeOfArn(functionOfUri(integration?.IntegrationUri)), "integration", r.RouteKey ?? "");
          }
        }),
      ),
    );

  // A file system sits in its mount targets' subnets, with their security groups.
  if (has("elasticfilesystem", "file-system"))
    work.push(
      Promise.all(
        ofType("elasticfilesystem", "file-system").map(async (fs) => {
          const targets = await collect(paginateDescribeMountTargets({ client: efs }, { FileSystemId: fs.id }), (p) => p.MountTargets);
          const groups = await Promise.all(targets.map(async (t) => (await efs.send(new DescribeMountTargetSecurityGroupsCommand({ MountTargetId: t.MountTargetId }))).SecurityGroups ?? []));
          place(
            fs.arn,
            targets.map((t) => t.SubnetId),
            groups.flat(),
          );
        }),
      ),
    );

  // What a tagged key encrypts: each data store names its key by ARN, key ID or alias.
  if (has("kms", "key"))
    work.push(
      (async () => {
        const aliases = await collect(paginateListAliases({ client: kms }, {}), (p) => p.Aliases);
        const keyOf = (value: string | undefined) => {
          if (!value) return undefined;
          const alias = aliases.find((a) => a.AliasName === value || a.AliasArn === value);
          return nodeOf("kms", "key", alias ? alias.TargetKeyId : value.startsWith("arn:") ? parseArn(value).id : value);
        };
        const encrypted = (from: string, value: string | undefined) => link(from, keyOf(value), "encryption");
        const reads: Promise<unknown>[] = [];
        for (const b of ofType("s3", "bucket"))
          reads.push(
            s3
              .send(new GetBucketEncryptionCommand({ Bucket: b.id }))
              .then((o) => encrypted(b.arn, o.ServerSideEncryptionConfiguration?.Rules?.find((r) => r.ApplyServerSideEncryptionByDefault?.SSEAlgorithm?.startsWith("aws:kms"))?.ApplyServerSideEncryptionByDefault?.KMSMasterKeyID))
              // No encryption configuration: none to link.
              .catch(() => undefined),
          );
        for (const q of ofType("sqs", "queue"))
          reads.push(
            (async () => {
              const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: q.id }));
              const { Attributes } = await sqs.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["KmsMasterKeyId"] }));
              encrypted(q.arn, Attributes?.KmsMasterKeyId);
            })().catch(() => undefined),
          );
        for (const t of ofType("dynamodb", "table")) reads.push(
            dynamodb
              .send(new DescribeTableCommand({ TableName: t.id }))
              .then((o) => encrypted(t.arn, o.Table?.SSEDescription?.KMSMasterKeyArn))
              .catch(() => undefined),
          );
        if (has("secretsmanager", "secret"))
          reads.push(collect(paginateListSecrets({ client: secrets }, {}), (p) => p.SecretList).then((all) => all.forEach((x) => encrypted(nodeOfArn(x.ARN) ?? "", x.KmsKeyId))).catch(() => undefined));
        if (has("rds", "db", "cluster"))
          reads.push(
            Promise.all([collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances), collect(paginateDescribeDBClusters({ client: rds }, {}), (p) => p.DBClusters)]).then(([instances, clusters]) => {
              for (const i of instances) if (i.StorageEncrypted) encrypted(nodeOfArn(i.DBInstanceArn) ?? "", i.KmsKeyId);
              for (const c of clusters) if (c.StorageEncrypted) encrypted(nodeOfArn(c.DBClusterArn) ?? "", c.KmsKeyId);
            }).catch(() => undefined),
          );
        if (has("elasticfilesystem", "file-system"))
          reads.push(collect(paginateDescribeFileSystems({ client: efs }, {}), (p) => p.FileSystems).then((all) => all.forEach((f) => encrypted(nodeOfArn(f.FileSystemArn) ?? "", f.KmsKeyId))).catch(() => undefined));
        for (const k of ofType("kinesis", "stream"))
          reads.push(kinesis.send(new DescribeStreamSummaryCommand({ StreamName: k.id })).then((o) => encrypted(k.arn, o.StreamDescriptionSummary?.EncryptionType === "KMS" ? o.StreamDescriptionSummary.KeyId : undefined)).catch(() => undefined));
        await Promise.all(reads);
      })(),
    );

  await Promise.all(work);

  // A security group rule that lets group A in to group B links what has A to what has B.
  const groupIds = sorted([...places.values()].flatMap((p) => p.groupIds));
  if (groupIds.length) {
    const groups = await collect(paginateDescribeSecurityGroups({ client: ec2 }, { GroupIds: groupIds }), (p) => p.SecurityGroups);
    const holders = (groupId: string | undefined) => [...places].filter(([, p]) => groupId && p.groupIds.includes(groupId)).map(([arn]) => arn);
    for (const g of groups)
      for (const permission of g.IpPermissions ?? [])
        for (const pair of permission.UserIdGroupPairs ?? []) for (const from of holders(pair.GroupId)) for (const to of holders(g.GroupId)) link(from, to, "network", permissionLabel(permission));
  }

  const nodes: TDiagramNode[] = resources.map((r) => {
    const subnet = r.service === "ec2" && r.type === "subnet" ? subnets.get(r.id) : undefined;
    const { arn, service, type, id, name, vpcId } = r;
    return { arn, service, type, id, name, vpcId, subnetIds: places.get(r.arn)?.subnetIds ?? [], zone: subnet?.zone ?? null, public: subnet ? subnet.public : null };
  });
  const unique = new Map(links.map((l) => [JSON.stringify([l.from, l.to, l.kind, l.label]), l]));
  const sortedLinks = [...unique.entries()].sort(([a], [b]) => order(a, b)).map(([, l]) => l);
  return { nodes, links: sortedLinks };
}
