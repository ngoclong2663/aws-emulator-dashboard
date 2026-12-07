import "server-only";

import { paginateListDistributions } from "@aws-sdk/client-cloudfront";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { DescribeAddressesCommand, paginateDescribeInstances, paginateDescribeVolumes } from "@aws-sdk/client-ec2";
import { DescribeLifecycleConfigurationCommand, paginateDescribeFileSystems } from "@aws-sdk/client-efs";
import { paginateDescribeLoadBalancers } from "@aws-sdk/client-elastic-load-balancing-v2";
import { DescribeStreamSummaryCommand } from "@aws-sdk/client-kinesis";
import { GetKeyRotationStatusCommand } from "@aws-sdk/client-kms";
import { paginateListFunctions } from "@aws-sdk/client-lambda";
import { paginateDescribeDBInstances } from "@aws-sdk/client-rds";
import { paginateListObjectsV2 } from "@aws-sdk/client-s3";
import { paginateDescribeParameters } from "@aws-sdk/client-ssm";

import type { TTaggedResource } from "@/features/tags/types";
import { getClients } from "@/server/emulator/clients";
import { cacheClusters, replicationGroups } from "@/server/elasticache/shared";
import { collect } from "@/server/vpc/shared";

import type { TCostFact } from "./cost-rules";
import { streamMode } from "./design";

const TENANCY: Record<string, string> = { dedicated: "Dedicated", host: "Host" };

/** What each tagged resource is, as far as its price goes, by ARN. Reads only the kinds present. */
export async function costFacts(resources: TTaggedResource[]): Promise<Map<string, TCostFact>> {
  const facts = new Map<string, TCostFact>();
  const ofType = (service: string, type: string) => resources.filter((r) => r.service === service && r.type === type);
  /** Each resource of this kind with what the service says of it: `idOf` gives its ID, or its ARN when `byArn`. */
  const match = <T,>(service: string, type: string, items: T[], idOf: (item: T) => string | undefined, factOf: (item: T) => TCostFact, byArn = false) => {
    const byId = new Map(items.map((item) => [idOf(item), item]));
    for (const r of ofType(service, type)) {
      const item = byId.get(byArn ? r.arn : r.id);
      if (item) facts.set(r.arn, factOf(item));
    }
  };
  const { ec2, elb, rds, s3, dynamodb, lambda, ssm, cloudfront, efs, kinesis, kms } = await getClients();
  const work: Promise<unknown>[] = [];

  if (ofType("ec2", "instance").length)
    work.push(
      Promise.all([
        collect(paginateDescribeInstances({ client: ec2 }, {}), (p) => p.Reservations).then((all) => all.flatMap((r) => r.Instances ?? [])),
        ec2.send(new DescribeAddressesCommand({})).then((r) => r.Addresses ?? []),
      ]).then(([instances, addresses]) => {
        // An Elastic IP is charged as its own resource.
        const elastic = new Set(addresses.map((a) => a.PublicIp));
        match("ec2", "instance", instances, (i) => i.InstanceId, (i) => ({
          kind: "instance",
          instanceType: i.InstanceType ?? "",
          platform: (i.Platform ?? "").toLowerCase() === "windows" ? "Windows" : "Linux",
          tenancy: TENANCY[i.Placement?.Tenancy ?? ""] ?? "Shared",
          running: i.State?.Name === "running" || i.State?.Name === "pending",
          publicIp: Boolean(i.PublicIpAddress) && !elastic.has(i.PublicIpAddress),
        }));
      }),
    );
  if (ofType("ec2", "volume").length)
    work.push(
      collect(paginateDescribeVolumes({ client: ec2 }, {}), (p) => p.Volumes).then((all) =>
        match("ec2", "volume", all, (v) => v.VolumeId, (v) => ({ kind: "volume", sizeGb: v.Size ?? 0, volumeType: v.VolumeType ?? "gp2" })),
      ),
    );
  for (const r of ofType("ec2", "natgateway")) facts.set(r.arn, { kind: "nat" });
  for (const r of ofType("ec2", "elastic-ip")) facts.set(r.arn, { kind: "address" });
  if (ofType("elasticloadbalancing", "loadbalancer").length)
    work.push(
      collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers).then((all) =>
        match("elasticloadbalancing", "loadbalancer", all, (l) => l.LoadBalancerArn, (l) => {
          const balancerType = l.Type ?? "application";
          const exposed = l.Scheme === "internet-facing" && balancerType !== "gateway";
          return { kind: "balancer", balancerType, publicZones: exposed ? (l.AvailabilityZones ?? []).length : 0 };
        }, true),
      ),
    );
  if (ofType("rds", "db").length)
    work.push(
      collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances).then((all) =>
        match("rds", "db", all, (d) => d.DBInstanceArn, (d) => ({
          kind: "database",
          instanceClass: d.DBInstanceClass ?? "",
          engine: d.Engine ?? "",
          multiAz: d.MultiAZ ?? false,
          storageGb: d.AllocatedStorage ?? 0,
          storageType: d.StorageType ?? "gp2",
        }), true),
      ),
    );
  if (ofType("elasticache", "replicationgroup").length)
    work.push(
      replicationGroups().then((all) =>
        match("elasticache", "replicationgroup", all, (g) => g.ARN, (g) => ({
          kind: "cache",
          nodeType: g.CacheNodeType ?? "",
          engine: g.Engine ?? "redis",
          nodes: Math.max(1, (g.MemberClusters ?? []).length),
        }), true),
      ),
    );
  if (ofType("elasticache", "cluster").length)
    work.push(
      cacheClusters().then((all) =>
        match("elasticache", "cluster", all, (c) => c.ARN, (c) => ({ kind: "cache", nodeType: c.CacheNodeType ?? "", engine: c.Engine ?? "redis", nodes: c.NumCacheNodes ?? 1 }), true),
      ),
    );
  for (const r of ofType("elasticache", "serverlesscache")) facts.set(r.arn, { kind: "serverless-cache" });
  for (const r of ofType("s3", "bucket"))
    work.push(
      collect(paginateListObjectsV2({ client: s3 }, { Bucket: r.id }), (p) => p.Contents).then((objects) =>
        facts.set(r.arn, { kind: "bucket", bytes: objects.reduce((sum, o) => sum + (o.Size ?? 0), 0) }),
      ),
    );
  for (const r of ofType("dynamodb", "table"))
    work.push(
      dynamodb.send(new DescribeTableCommand({ TableName: r.id })).then(({ Table: t }) =>
        facts.set(r.arn, {
          kind: "table",
          bytes: t?.TableSizeBytes ?? 0,
          onDemand: t?.BillingModeSummary?.BillingMode === "PAY_PER_REQUEST",
          read: t?.ProvisionedThroughput?.ReadCapacityUnits ?? 0,
          write: t?.ProvisionedThroughput?.WriteCapacityUnits ?? 0,
        }),
      ),
    );
  if (ofType("lambda", "function").length)
    work.push(
      collect(paginateListFunctions({ client: lambda }, {}), (p) => p.Functions).then((all) =>
        match("lambda", "function", all, (f) => f.FunctionName, (f) => ({ kind: "function", arm: f.Architectures?.[0] === "arm64", memoryMb: f.MemorySize ?? 128 })),
      ),
    );
  for (const r of ofType("sqs", "queue")) facts.set(r.arn, { kind: "queue", fifo: r.id.endsWith(".fifo") });
  for (const r of ofType("sns", "topic")) facts.set(r.arn, { kind: "topic", fifo: r.id.endsWith(".fifo") });
  for (const r of ofType("route53", "hostedzone")) facts.set(r.arn, { kind: "dns" });
  for (const r of ofType("apigateway", "api")) facts.set(r.arn, { kind: "api" });
  if (ofType("cloudfront", "distribution").length)
    work.push(
      collect(paginateListDistributions({ client: cloudfront }, {}), (p) => p.DistributionList?.Items).then((all) =>
        match("cloudfront", "distribution", all, (d) => d.Id, (d) => ({ kind: "cdn", priceClass: d.PriceClass ?? "PriceClass_All" })),
      ),
    );
  for (const r of ofType("events", "event-bus")) facts.set(r.arn, { kind: "bus" });
  for (const r of ofType("secretsmanager", "secret")) facts.set(r.arn, { kind: "secret" });
  if (ofType("ssm", "parameter").length)
    work.push(
      collect(paginateDescribeParameters({ client: ssm }, {}), (p) => p.Parameters).then((all) =>
        match("ssm", "parameter", all, (p) => p.Name, (p) => ({ kind: "parameter", advanced: p.Tier === "Advanced" })),
      ),
    );
  if (ofType("elasticfilesystem", "file-system").length)
    work.push(
      collect(paginateDescribeFileSystems({ client: efs }, {}), (p) => p.FileSystems).then((all) =>
        Promise.all(
          ofType("elasticfilesystem", "file-system").map(async (r) => {
            const f = all.find((x) => x.FileSystemId === r.id);
            if (!f) return;
            const { LifecyclePolicies } = await efs.send(new DescribeLifecycleConfigurationCommand({ FileSystemId: r.id }));
            facts.set(r.arn, { kind: "efs", throughput: f.ThroughputMode ?? "bursting", infrequentAccess: (LifecyclePolicies ?? []).some((l) => l.TransitionToIA) });
          }),
        ),
      ),
    );
  for (const r of ofType("kinesis", "stream"))
    work.push(
      kinesis.send(new DescribeStreamSummaryCommand({ StreamName: r.id })).then(({ StreamDescriptionSummary: s }) =>
        facts.set(r.arn, { kind: "stream", mode: streamMode(s?.StreamModeDetails?.StreamMode), shards: streamMode(s?.StreamModeDetails?.StreamMode) === "on-demand" ? 0 : (s?.OpenShardCount ?? 0), retentionHours: s?.RetentionPeriodHours ?? 24 }),
      ),
    );
  for (const r of ofType("kms", "key")) work.push(kms.send(new GetKeyRotationStatusCommand({ KeyId: r.id })).then((o) => facts.set(r.arn, { kind: "key", rotation: o.KeyRotationEnabled ?? false })));
  await Promise.all(work);
  return facts;
}
