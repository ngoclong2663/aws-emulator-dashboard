import "server-only";

import { GetApiCommand, GetStageCommand } from "@aws-sdk/client-apigatewayv2";
import { DescribePoliciesCommand, paginateDescribeAutoScalingGroups } from "@aws-sdk/client-auto-scaling";
import { paginateListDistributions } from "@aws-sdk/client-cloudfront";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { DescribeLaunchTemplateVersionsCommand, paginateDescribeInstances, paginateDescribeVolumes } from "@aws-sdk/client-ec2";
import { DescribeLifecycleConfigurationCommand, paginateDescribeFileSystems } from "@aws-sdk/client-efs";
import { paginateDescribeListeners, paginateDescribeLoadBalancers, paginateDescribeRules, paginateDescribeTargetGroups } from "@aws-sdk/client-elastic-load-balancing-v2";
import { DescribeRuleCommand } from "@aws-sdk/client-eventbridge";
import { GetInstanceProfileCommand, GetRolePolicyCommand, type IAMClient, ListRolePoliciesCommand } from "@aws-sdk/client-iam";
import { DescribeStreamSummaryCommand } from "@aws-sdk/client-kinesis";
import { GetKeyRotationStatusCommand } from "@aws-sdk/client-kms";
import { paginateListFunctions } from "@aws-sdk/client-lambda";
import { paginateDescribeDBInstances } from "@aws-sdk/client-rds";
import { GetBucketVersioningCommand } from "@aws-sdk/client-s3";
import { paginateListSecrets } from "@aws-sdk/client-secrets-manager";
import { GetQueueAttributesCommand, GetQueueUrlCommand } from "@aws-sdk/client-sqs";
import { GetHostedZoneCommand } from "@aws-sdk/client-route-53";
import { GetTopicAttributesCommand } from "@aws-sdk/client-sns";
import { GetParametersCommand } from "@aws-sdk/client-ssm";

import type { TDesignFact, TTagDesign, TTaggedResource } from "@/features/tags/types";
import { getEmulatorConfig } from "@/server/emulator/config";
import { getClients } from "@/server/emulator/clients";
import { replicationGroups } from "@/server/elasticache/shared";
import { collect as collectIam } from "@/server/iam/paginate";
import { collect } from "@/server/vpc/shared";

import { forwardsTo, plainDns, recordsOf, tagDiagram } from "./diagram";
import { allowStatements, order } from "./rules";

const lastPart = (arn: string | undefined) => (arn ? (arn.split("/").pop() ?? null) : null);

/** A stream's mode as designs write it: "on-demand" or "provisioned". */
export const streamMode = (mode: string | undefined) => (mode === "ON_DEMAND" ? "on-demand" : "provisioned");

/** The days of a move to Infrequent Access: AFTER_30_DAYS → 30, AFTER_1_DAY → 1; null for none. */
export const lifecycleDays = (transition: string | undefined) => {
  const days = /^AFTER_(\d+)_DAYS?$/u.exec(transition ?? "")?.[1];
  return days === undefined ? null : Number(days);
};

/** What each tagged resource is for the designer, by ARN. Only the kinds present are read. */
/** The role in an instance profile; null when the profile is gone (a terminated instance still names it after a destroy). */
async function roleOfProfile(iam: IAMClient, name: string): Promise<string | null> {
  try {
    return (await iam.send(new GetInstanceProfileCommand({ InstanceProfileName: name }))).InstanceProfile?.Roles?.[0]?.RoleName ?? null;
  } catch (err) {
    // The JavaScript SDK calls it NoSuchEntityException.
    const code = (err as { name?: string } | null)?.name;
    if (code === "NoSuchEntity" || code === "NoSuchEntityException") return null;
    throw err;
  }
}

export async function designFacts(resources: TTaggedResource[]): Promise<Map<string, TDesignFact>> {
  const facts = new Map<string, TDesignFact>();
  const ofType = (service: string, type: string) => resources.filter((r) => r.service === service && r.type === type);
  const { ec2, elb, rds, s3, dynamodb, lambda, ssm, sqs, iam, eventbridge, secrets, autoscaling, sns, cloudfront, route53, apigateway, efs, kinesis, kms } = await getClients();
  const work: Promise<unknown>[] = [];

  const instances = ofType("ec2", "instance");
  if (instances.length)
    work.push(
      (async () => {
        const [all, volumes] = await Promise.all([
          collect(paginateDescribeInstances({ client: ec2 }, {}), (p) => p.Reservations).then((rs) => rs.flatMap((r) => r.Instances ?? [])),
          collect(paginateDescribeVolumes({ client: ec2 }, {}), (p) => p.Volumes),
        ]);
        await Promise.all(
          instances.map(async (r) => {
            const i = all.find((x) => x.InstanceId === r.id);
            if (!i) return;
            // The root volume: the one on the root device, else the first.
            const mapping = i.BlockDeviceMappings?.find((m) => m.DeviceName && m.DeviceName === i.RootDeviceName) ?? i.BlockDeviceMappings?.[0];
            const volume = volumes.find((v) => v.VolumeId === mapping?.Ebs?.VolumeId);
            const profile = lastPart(i.IamInstanceProfile?.Arn);
            const role = profile ? await roleOfProfile(iam, profile) : null;
            facts.set(r.arn, {
              kind: "instance",
              instanceType: i.InstanceType ?? "",
              state: i.State?.Name ?? "",
              publicIp: Boolean(i.PublicIpAddress),
              volumeGb: volume?.Size ?? null,
              volumeType: volume?.VolumeType ?? null,
              role,
              group: i.Tags?.find((t) => t.Key === "aws:autoscaling:groupName")?.Value ?? null,
            });
          }),
        );
      })(),
    );

  const balancers = ofType("elasticloadbalancing", "loadbalancer");
  if (balancers.length)
    work.push(
      collect(paginateDescribeLoadBalancers({ client: elb }, {}), (p) => p.LoadBalancers).then((all) =>
        Promise.all(
          balancers.map(async (r) => {
            const lb = all.find((x) => x.LoadBalancerArn === r.arn);
            if (!lb) return;
            const listeners = await collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: r.arn }), (p) => p.Listeners);
            facts.set(r.arn, {
              kind: "balancer",
              balancerType: lb.Type ?? "application",
              scheme: lb.Scheme ?? "internet-facing",
              dnsName: lb.DNSName ?? "",
              ports: listeners.flatMap((l) => (l.Port ? [l.Port] : [])).sort((a, b) => a - b),
            });
          }),
        ),
      ),
    );

  const groups = ofType("elasticloadbalancing", "targetgroup");
  if (groups.length)
    work.push(
      (async () => {
        const all = await collect(paginateDescribeTargetGroups({ client: elb }, {}), (p) => p.TargetGroups);
        const mine = all.filter((x) => groups.some((r) => r.arn === x.TargetGroupArn));
        // The lowest priority of the listener rules (not the default) that forward to each group.
        const priority = new Map<string, number>();
        const balancerArns = [...new Set(mine.flatMap((tg) => tg.LoadBalancerArns ?? []))];
        await Promise.all(
          balancerArns.map(async (lb) => {
            const listeners = await collect(paginateDescribeListeners({ client: elb }, { LoadBalancerArn: lb }), (p) => p.Listeners);
            await Promise.all(
              listeners.map(async (l) => {
                for (const rule of await collect(paginateDescribeRules({ client: elb }, { ListenerArn: l.ListenerArn }), (p) => p.Rules)) {
                  const p = Number(rule.Priority);
                  if (rule.IsDefault || !Number.isInteger(p)) continue;
                  for (const tg of forwardsTo(rule.Actions)) if (tg) priority.set(tg, Math.min(priority.get(tg) ?? p, p));
                }
              }),
            );
          }),
        );
        for (const tg of mine)
          facts.set(tg.TargetGroupArn ?? "", { kind: "targetgroup", targetType: tg.TargetType ?? "instance", port: tg.Port ?? null, priority: priority.get(tg.TargetGroupArn ?? "") ?? null });
      })(),
    );

  if (ofType("rds", "db").length)
    work.push(
      collect(paginateDescribeDBInstances({ client: rds }, {}), (p) => p.DBInstances).then((all) => {
        for (const r of ofType("rds", "db")) {
          const d = all.find((x) => x.DBInstanceArn === r.arn);
          if (d)
            facts.set(r.arn, {
              kind: "database",
              engine: d.Engine ?? "",
              instanceClass: d.DBInstanceClass ?? "",
              storageGb: d.AllocatedStorage ?? 0,
              multiAz: d.MultiAZ ?? false,
              address: d.Endpoint?.Address ?? null,
            });
        }
      }),
    );

  if (ofType("elasticache", "replicationgroup").length)
    work.push(
      replicationGroups().then((all) => {
        for (const r of ofType("elasticache", "replicationgroup")) {
          const g = all.find((x) => x.ARN === r.arn);
          if (g)
            facts.set(r.arn, {
              kind: "cache",
              engine: g.Engine ?? "redis",
              nodeType: g.CacheNodeType ?? "",
              nodes: Math.max(1, (g.MemberClusters ?? []).length),
              address: g.NodeGroups?.[0]?.PrimaryEndpoint?.Address ?? null,
            });
        }
      }),
    );

  for (const r of ofType("s3", "bucket"))
    work.push(s3.send(new GetBucketVersioningCommand({ Bucket: r.id })).then((v) => facts.set(r.arn, { kind: "bucket", versioning: v.Status === "Enabled" })));

  for (const r of ofType("dynamodb", "table"))
    work.push(
      dynamodb.send(new DescribeTableCommand({ TableName: r.id })).then(({ Table: t }) => {
        const key = (type: string) => t?.KeySchema?.find((k) => k.KeyType === type)?.AttributeName ?? null;
        facts.set(r.arn, {
          kind: "table",
          partitionKey: key("HASH") ?? "",
          sortKey: key("RANGE"),
          onDemand: t?.BillingModeSummary?.BillingMode === "PAY_PER_REQUEST",
          read: t?.ProvisionedThroughput?.ReadCapacityUnits ?? 0,
          write: t?.ProvisionedThroughput?.WriteCapacityUnits ?? 0,
        });
      }),
    );

  for (const r of ofType("sqs", "queue"))
    work.push(
      (async () => {
        const { QueueUrl } = await sqs.send(new GetQueueUrlCommand({ QueueName: r.id }));
        const { Attributes: a } = await sqs.send(new GetQueueAttributesCommand({ QueueUrl, AttributeNames: ["FifoQueue", "RedrivePolicy"] }));
        let deadLetterArn: string | null = null;
        try {
          deadLetterArn = (JSON.parse(a?.RedrivePolicy ?? "null") as { deadLetterTargetArn?: string } | null)?.deadLetterTargetArn ?? null;
        } catch {
          // Not JSON: no dead-letter queue to report.
        }
        facts.set(r.arn, { kind: "queue", fifo: a?.FifoQueue === "true", url: QueueUrl ?? "", deadLetterArn });
      })(),
    );

  if (ofType("lambda", "function").length)
    work.push(
      collect(paginateListFunctions({ client: lambda }, {}), (p) => p.Functions).then((all) => {
        for (const r of ofType("lambda", "function")) {
          const f = all.find((x) => x.FunctionName === r.id);
          if (f)
            facts.set(r.arn, {
              kind: "function",
              runtime: f.Runtime ?? null,
              memoryMb: f.MemorySize ?? 128,
              inVpc: (f.VpcConfig?.SubnetIds ?? []).length > 0,
              role: lastPart(f.Role),
            });
        }
      }),
    );

  for (const r of ofType("events", "rule"))
    work.push(
      (async () => {
        // rule/name is on the default bus, rule/bus/name on a bus of its own.
        const cut = r.id.lastIndexOf("/");
        const out = await eventbridge.send(new DescribeRuleCommand({ Name: r.id.slice(cut + 1), EventBusName: cut === -1 ? "default" : r.id.slice(0, cut) }));
        facts.set(r.arn, { kind: "rule", pattern: out.EventPattern ?? null });
      })(),
    );

  const parameters = ofType("ssm", "parameter");
  // GetParameters takes 10 names at a time. SecureString values aren't read.
  for (let i = 0; i < parameters.length; i += 10)
    work.push(
      ssm.send(new GetParametersCommand({ Names: parameters.slice(i, i + 10).map((r) => r.id) })).then((out) => {
        for (const p of out.Parameters ?? []) {
          const r = parameters.find((x) => x.id === p.Name);
          if (r) facts.set(r.arn, { kind: "parameter", path: p.Name ?? r.id, type: p.Type ?? "String", value: p.Type === "SecureString" ? null : (p.Value ?? "") });
        }
      }),
    );

  if (ofType("secretsmanager", "secret").length)
    work.push(
      collect(paginateListSecrets({ client: secrets }, {}), (p) => p.SecretList).then((all) => {
        for (const r of ofType("secretsmanager", "secret")) {
          const s = all.find((x) => x.ARN === r.arn);
          if (s) facts.set(r.arn, { kind: "secret", name: s.Name ?? r.id });
        }
      }),
    );

  for (const r of ofType("iam", "role"))
    work.push(
      (async () => {
        const names = (await collectIam((Marker) => iam.send(new ListRolePoliciesCommand({ RoleName: r.id, Marker })), (p) => p.PolicyNames)).sort(order);
        const documents = await Promise.all(names.map(async (name) => (await iam.send(new GetRolePolicyCommand({ RoleName: r.id, PolicyName: name }))).PolicyDocument ?? ""));
        facts.set(r.arn, { kind: "role", statements: documents.flatMap(allowStatements) });
      })(),
    );

  if (ofType("autoscaling", "auto-scaling-group").length)
    work.push(
      collect(paginateDescribeAutoScalingGroups({ client: autoscaling }, {}), (p) => p.AutoScalingGroups).then((all) =>
        Promise.all(
          ofType("autoscaling", "auto-scaling-group").map(async (r) => {
            const g = all.find((x) => x.AutoScalingGroupName === r.id);
            if (!g) return;
            const spec = g.LaunchTemplate ?? g.MixedInstancesPolicy?.LaunchTemplate?.LaunchTemplateSpecification;
            const [versions, policies] = await Promise.all([
              spec?.LaunchTemplateId
                ? ec2.send(new DescribeLaunchTemplateVersionsCommand({ LaunchTemplateId: spec.LaunchTemplateId, Versions: [spec.Version ?? "$Default"] })).then((o) => o.LaunchTemplateVersions ?? [])
                : Promise.resolve([]),
              autoscaling.send(new DescribePoliciesCommand({ AutoScalingGroupName: g.AutoScalingGroupName })).then((o) => o.ScalingPolicies ?? []),
            ]);
            const data = versions[0]?.LaunchTemplateData;
            const ebs = data?.BlockDeviceMappings?.[0]?.Ebs;
            const profile = data?.IamInstanceProfile?.Name ?? lastPart(data?.IamInstanceProfile?.Arn);
            const cpu = policies.find((p) => p.PolicyType === "TargetTrackingScaling" && p.TargetTrackingConfiguration?.PredefinedMetricSpecification?.PredefinedMetricType === "ASGAverageCPUUtilization");
            facts.set(r.arn, {
              kind: "group",
              instanceType: data?.InstanceType ?? "",
              volumeGb: ebs?.VolumeSize ?? null,
              volumeType: ebs?.VolumeType ?? null,
              min: g.MinSize ?? 0,
              max: g.MaxSize ?? 0,
              desired: g.DesiredCapacity ?? 0,
              cpuTarget: cpu?.TargetTrackingConfiguration?.TargetValue ?? null,
              role: profile ? await roleOfProfile(iam, profile) : null,
            });
          }),
        ),
      ),
    );

  for (const r of ofType("sns", "topic"))
    work.push(sns.send(new GetTopicAttributesCommand({ TopicArn: r.arn })).then((o) => facts.set(r.arn, { kind: "topic", fifo: o.Attributes?.FifoTopic === "true" })));

  for (const r of ofType("ec2", "natgateway")) facts.set(r.arn, { kind: "nat" });

  if (ofType("cloudfront", "distribution").length)
    work.push(
      collect(paginateListDistributions({ client: cloudfront }, {}), (p) => p.DistributionList?.Items).then((all) => {
        for (const r of ofType("cloudfront", "distribution")) {
          const d = all.find((x) => x.Id === r.id);
          if (d) facts.set(r.arn, { kind: "cdn", priceClass: d.PriceClass ?? "PriceClass_All", domainName: d.DomainName ?? "" });
        }
      }),
    );

  for (const r of ofType("route53", "hostedzone"))
    work.push(
      Promise.all([route53.send(new GetHostedZoneCommand({ Id: r.id })), recordsOf(route53, r.id)]).then(([zone, records]) =>
        facts.set(r.arn, {
          kind: "dns",
          domain: plainDns(zone.HostedZone?.Name),
          records: records
            .filter((x) => x.Type === "A" && x.AliasTarget)
            .map((x) => ({ name: plainDns(x.Name), failover: x.Failover ?? null, weight: x.Weight ?? null })),
        }),
      ),
    );

  for (const r of ofType("apigateway", "api"))
    work.push(
      Promise.all([
        apigateway.send(new GetApiCommand({ ApiId: r.id })),
        // No $default stage: no throttling to read.
        apigateway.send(new GetStageCommand({ ApiId: r.id, StageName: "$default" })).catch(() => null),
      ]).then(([api, stage]) =>
        facts.set(r.arn, {
          kind: "api",
          endpoint: api.ApiEndpoint ?? "",
          throttleRate: stage?.DefaultRouteSettings?.ThrottlingRateLimit ?? null,
          throttleBurst: stage?.DefaultRouteSettings?.ThrottlingBurstLimit ?? null,
        }),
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
            const toIa = LifecyclePolicies?.find((l) => l.TransitionToIA)?.TransitionToIA;
            facts.set(r.arn, { kind: "efs", throughput: f.ThroughputMode ?? "bursting", lifecycleDays: lifecycleDays(toIa) });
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

  for (const r of ofType("kms", "key"))
    work.push(kms.send(new GetKeyRotationStatusCommand({ KeyId: r.id })).then((o) => facts.set(r.arn, { kind: "key", rotation: o.KeyRotationEnabled ?? false })));

  await Promise.all(work);
  return facts;
}

/** The tagged stack as the designer reads it: GET /tags/design. */
export async function tagDesign(key: string, value: string | undefined): Promise<TTagDesign> {
  const diagram = await tagDiagram(key, value);
  const facts = diagram.nodes.length ? await designFacts(diagram.nodes.map((n) => ({ ...n, tags: {} }))) : new Map<string, TDesignFact>();
  return { region: getEmulatorConfig().region, nodes: diagram.nodes.map((n) => ({ ...n, fact: facts.get(n.arn) ?? null })), links: diagram.links };
}
