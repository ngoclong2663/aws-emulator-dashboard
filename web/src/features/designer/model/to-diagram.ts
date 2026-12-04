/**
 * A design as the nodes and links epic 16's diagram draws for an applied stack, so a design and
 * the stack its Terraform makes give the same picture. What the Terraform would make around the
 * components is here too (VPC, subnets, security groups, target groups, roles…): the layout draws
 * some as groups or lines and lists the rest.
 */
import type { TLayoutInput, TLayoutLink } from "@/features/tags/diagram/layout";
import type { TCostFact, TDiagramNode } from "@/features/tags/types";

import { connectionRule, networkPort, type TComponent, type TDesign } from "./design";

const ACCOUNT = "000000000000";

/** Instances, load balancers, databases, caches, file systems, and functions placed in it, need the VPC. */
export const needsVpc = (c: TComponent) =>
  c.kind === "instance" ||
  c.kind === "group" ||
  c.kind === "nat" ||
  c.kind === "balancer" ||
  c.kind === "database" ||
  c.kind === "cache" ||
  c.kind === "efs" ||
  (c.kind === "function" && c.options.inVpc);

/** What has a security group of its own: what sits in the VPC, but a NAT gateway. */
export const hasSecurityGroup = (c: TComponent) => needsVpc(c) && c.kind !== "nat";

/** The rule a bus gets for each target: "shop-events-to-shop-jobs", at most 64 characters. */
export const busRuleName = (bus: string, target: string) => `${bus}-to-${target}`.slice(0, 64);

/** The design as a diagram: what the Terraform will make, and the lines between. */
export function designToDiagram(design: TDesign): TLayoutInput {
  const { nodes, links } = designResources(design);
  return { nodes, links };
}

/** Every resource the design makes, its links, and what each paid one is (by ARN), for the cost. */
export function designResources(design: TDesign): TLayoutInput & { facts: Map<string, TCostFact> } {
  const { name: d, region } = design;
  const nodes: TDiagramNode[] = [];
  const links: TLayoutLink[] = [];
  const facts = new Map<string, TCostFact>();
  const priced = (arn: string, fact: TCostFact) => {
    facts.set(arn, fact);
    return arn;
  };
  const arnOf = new Map<string, string>();
  // A queue's dead-letter queue is encrypted with the queue's key too.
  const deadLetterOf = new Map<string, string>();
  const node = (service: string, type: string, id: string, name: string, resource: string, more: Partial<TDiagramNode> = {}) => {
    const arn = service === "s3" ? `arn:aws:s3:::${resource}` : service === "iam" ? `arn:aws:iam::${ACCOUNT}:${resource}` : `arn:aws:${service}:${region}:${ACCOUNT}:${resource}`;
    nodes.push({ arn, service, type, id, name, vpcId: null, subnetIds: [], zone: null, public: null, ...more });
    return arn;
  };

  const vpcId = `vpc-${d}`;
  const subnet = (tier: "public" | "private", zone: "a" | "b") => `subnet-${d}-${tier}-${zone}`;
  const publicSubnets = [subnet("public", "a"), subnet("public", "b")];
  const privateSubnets = [subnet("private", "a"), subnet("private", "b")];
  if (design.components.some(needsVpc)) {
    node("ec2", "vpc", vpcId, `${d}-vpc`, `vpc/${vpcId}`, { vpcId });
    for (const tier of ["public", "private"] as const) {
      for (const zone of ["a", "b"] as const) node("ec2", "subnet", subnet(tier, zone), `${d}-${tier}-${zone}`, `subnet/${subnet(tier, zone)}`, { vpcId, zone: `${region}${zone}`, public: tier === "public" });
    }
    node("ec2", "internet-gateway", `igw-${d}`, `${d}-igw`, `internet-gateway/igw-${d}`, { vpcId });
    node("ec2", "route-table", `rtb-${d}-public`, `${d}-public`, `route-table/rtb-${d}-public`, { vpcId });
  }

  const byId = new Map(design.components.map((c) => [c.id, c]));
  const out = (c: TComponent) => design.connections.filter((k) => k.from === c.id).flatMap((k) => (byId.has(k.to) ? [byId.get(k.to) as TComponent] : []));
  const securityGroup = (c: TComponent) => node("ec2", "security-group", `sg-${c.name}`, c.name, `security-group/sg-${c.name}`, { vpcId });
  const inVpc = (subnetIds: string[]) => ({ vpcId, subnetIds: [...subnetIds].sort() });

  for (const c of design.components) {
    const n = c.name;
    switch (c.kind) {
      case "instance":
        arnOf.set(
          c.id,
          priced(node("ec2", "instance", n, n, `instance/${n}`, inVpc([(c.options.public ? publicSubnets : privateSubnets)[c.options.zone === "b" ? 1 : 0] as string])), {
            kind: "instance",
            instanceType: c.options.instanceType,
            platform: "Linux",
            tenancy: "Shared",
            running: true,
            publicIp: c.options.public,
          }),
        );
        priced(node("ec2", "volume", `vol-${n}`, n, `volume/vol-${n}`), { kind: "volume", sizeGb: c.options.volumeGb, volumeType: c.options.volumeType });
        securityGroup(c);
        break;
      case "balancer":
        arnOf.set(
          c.id,
          priced(node("elasticloadbalancing", "loadbalancer", `app/${n}/${d}`, n, `loadbalancer/app/${n}/${d}`, inVpc(c.options.scheme === "internal" ? privateSubnets : publicSubnets)), {
            kind: "balancer",
            balancerType: "application",
            publicZones: c.options.scheme === "internet-facing" ? 2 : 0,
          }),
        );
        node("elasticloadbalancing", "listener", `app/${n}/${d}/http`, `${n} HTTP :${c.options.port}`, `listener/app/${n}/${d}/http`, { vpcId });
        securityGroup(c);
        break;
      case "database":
        arnOf.set(
          c.id,
          priced(node("rds", "db", n, n, `db:${n}`, inVpc(privateSubnets)), {
            kind: "database",
            instanceClass: c.options.instanceClass,
            engine: c.options.engine,
            multiAz: c.options.multiAz,
            storageGb: c.options.storageGb,
            storageType: "gp2",
          }),
        );
        securityGroup(c);
        break;
      case "cache":
        arnOf.set(
          c.id,
          priced(node("elasticache", "replicationgroup", n, n, `replicationgroup:${n}`, inVpc(privateSubnets)), {
            kind: "cache",
            nodeType: c.options.nodeType,
            engine: c.options.engine,
            nodes: c.options.nodes,
          }),
        );
        securityGroup(c);
        break;
      case "bucket":
        arnOf.set(c.id, priced(node("s3", "bucket", n, n, n), { kind: "bucket", bytes: 0 }));
        break;
      case "table":
        arnOf.set(
          c.id,
          priced(node("dynamodb", "table", n, n, `table/${n}`), {
            kind: "table",
            bytes: 0,
            onDemand: c.options.billing === "on-demand",
            read: c.options.read,
            write: c.options.write,
          }),
        );
        break;
      case "queue": {
        const queue = c.options.fifo ? `${n}.fifo` : n;
        arnOf.set(c.id, priced(node("sqs", "queue", queue, queue, queue), { kind: "queue", fifo: c.options.fifo }));
        const dlq = `${n}-dlq${c.options.fifo ? ".fifo" : ""}`;
        if (c.options.deadLetter) deadLetterOf.set(c.id, priced(node("sqs", "queue", dlq, dlq, dlq), { kind: "queue", fifo: c.options.fifo }));
        break;
      }
      case "function":
        arnOf.set(c.id, priced(node("lambda", "function", n, n, `function:${n}`, c.options.inVpc ? inVpc(privateSubnets) : {}), { kind: "function", arm: false, memoryMb: c.options.memoryMb }));
        if (c.options.inVpc) securityGroup(c);
        node("iam", "role", `${n}-role`, `${n}-role`, `role/${n}-role`);
        break;
      case "bus":
        arnOf.set(c.id, priced(node("events", "event-bus", n, n, `event-bus/${n}`), { kind: "bus" }));
        break;
      case "parameter":
        arnOf.set(c.id, priced(node("ssm", "parameter", c.options.path, c.options.path, `parameter${c.options.path}`), { kind: "parameter", advanced: false }));
        break;
      case "secret":
        arnOf.set(c.id, priced(node("secretsmanager", "secret", n, n, `secret:${n}`), { kind: "secret" }));
        break;
      case "group": {
        // The group, its launch template, and the instances it runs now: each named after the group, spread over both zones.
        const group = node("autoscaling", "auto-scaling-group", n, n, `autoScalingGroup:${d}:autoScalingGroupName/${n}`, inVpc(privateSubnets));
        arnOf.set(c.id, group);
        node("ec2", "launch-template", `lt-${n}`, n, `launch-template/lt-${n}`);
        for (let i = 0; i < c.options.desired; i++) {
          const id = `${n}-${i + 1}`;
          const instance = priced(node("ec2", "instance", id, n, `instance/${id}`, inVpc([privateSubnets[i % 2] as string])), {
            kind: "instance",
            instanceType: c.options.instanceType,
            platform: "Linux",
            tenancy: "Shared",
            running: true,
            publicIp: false,
          });
          priced(node("ec2", "volume", `vol-${id}`, n, `volume/vol-${id}`), { kind: "volume", sizeGb: c.options.volumeGb, volumeType: c.options.volumeType });
          links.push({ from: group, to: instance, kind: "member", label: "" });
        }
        securityGroup(c);
        break;
      }
      case "topic": {
        const topic = c.options.fifo ? `${n}.fifo` : n;
        arnOf.set(c.id, priced(node("sns", "topic", topic, topic, topic), { kind: "topic", fifo: c.options.fifo }));
        break;
      }
      case "nat":
        for (const zone of c.options.perZone ? (["a", "b"] as const) : (["a"] as const)) {
          priced(node("ec2", "natgateway", `nat-${n}-${zone}`, `${n}-${zone}`, `natgateway/nat-${n}-${zone}`, inVpc([subnet("public", zone)])), { kind: "nat" });
          priced(node("ec2", "elastic-ip", `eipalloc-${n}-${zone}`, `${n}-${zone}`, `elastic-ip/eipalloc-${n}-${zone}`), { kind: "address" });
          node("ec2", "route-table", `rtb-${d}-private-${zone}`, `${d}-private-${zone}`, `route-table/rtb-${d}-private-${zone}`, { vpcId });
        }
        break;
      case "cdn":
        arnOf.set(c.id, priced(node("cloudfront", "distribution", n, n, `distribution/${n}`), { kind: "cdn", priceClass: c.options.priceClass }));
        break;
      case "dns":
        arnOf.set(c.id, priced(node("route53", "hostedzone", n, n, `hostedzone/${n}`), { kind: "dns" }));
        break;
      case "api":
        arnOf.set(c.id, priced(node("apigateway", "api", n, n, `/apis/${n}`), { kind: "api" }));
        break;
      case "efs":
        // Its mount targets, one in each private subnet, have no tags: the file system sits in both.
        arnOf.set(
          c.id,
          priced(node("elasticfilesystem", "file-system", `fs-${n}`, n, `file-system/fs-${n}`, inVpc(privateSubnets)), {
            kind: "efs",
            throughput: c.options.throughput,
            infrequentAccess: c.options.lifecycle !== "none",
          }),
        );
        securityGroup(c);
        break;
      case "stream":
        arnOf.set(c.id, priced(node("kinesis", "stream", n, n, `stream/${n}`), { kind: "stream", mode: c.options.mode, shards: c.options.shards, retentionHours: c.options.retentionHours }));
        break;
      case "key":
        // Its alias has no tags.
        arnOf.set(c.id, priced(node("kms", "key", n, n, `key/${n}`), { kind: "key", rotation: c.options.rotation }));
        break;
    }
    // An instance or group that calls AWS services gets a role (its instance profile); mounting a file system is a security group rule.
    if ((c.kind === "instance" || c.kind === "group") && out(c).some((t) => connectionRule(c.kind, t.kind)?.label && networkPort(t) === null)) node("iam", "role", `${n}-role`, `${n}-role`, `role/${n}-role`);
  }

  for (const c of design.components) {
    const from = arnOf.get(c.id) as string;
    for (const t of out(c)) {
      const rule = connectionRule(c.kind, t.kind);
      const to = arnOf.get(t.id);
      if (!rule || !to) continue;
      if (c.kind === "balancer") {
        // Instances and groups share one target group; a Lambda target group holds one function.
        const onInstances = t.kind === "instance" || t.kind === "group";
        const group = onInstances ? `${c.name}-tg` : `${c.name}-${t.name}`.slice(0, 32);
        const groupArn = `arn:aws:elasticloadbalancing:${region}:${ACCOUNT}:targetgroup/${group}/${d}`;
        if (!nodes.some((x) => x.arn === groupArn)) {
          nodes.push({ arn: groupArn, service: "elasticloadbalancing", type: "targetgroup", id: `${group}/${d}`, name: group, vpcId: onInstances ? vpcId : null, subnetIds: [], zone: null, public: null });
          links.push({ from, to: groupArn, kind: "listener", label: `HTTP :${c.options.port}` });
        }
        links.push({ from: groupArn, to, kind: "target", label: t.kind === "instance" ? `port ${c.options.targetPort}` : "" });
        // The group registers its instances: the target group lists them too.
        if (t.kind === "group") for (const m of links.filter((l) => l.kind === "member" && l.from === to)) links.push({ from: groupArn, to: m.to, kind: "target", label: `port ${c.options.targetPort}` });
      } else if (c.kind === "topic") {
        links.push({ from, to, kind: "subscription", label: "" });
      } else if (c.kind === "cdn") {
        // As the Terraform: the first origin answers by default, the others their path.
        const first = out(c).find((x) => x.kind === "bucket" || x.kind === "balancer");
        links.push({ from, to, kind: "origin", label: first?.id === t.id ? "default" : `/${t.name}/*` });
      } else if (c.kind === "dns") {
        const targets = out(c).filter((x) => x.kind === "cdn" || x.kind === "balancer");
        const label = c.options.routing === "failover" ? (targets[0]?.id === t.id ? "primary" : "secondary") : c.options.routing === "weighted" ? "weighted" : "";
        links.push({ from, to, kind: "alias", label });
      } else if (c.kind === "api") {
        const first = out(c).find((x) => x.kind === "function");
        for (const key of first?.id === t.id ? ["$default"] : [`ANY /${t.name}`, `ANY /${t.name}/{proxy+}`]) links.push({ from, to, kind: "integration", label: key });
      } else if (t.kind === "key") {
        links.push({ from, to, kind: "encryption", label: "" });
        const deadLetter = deadLetterOf.get(c.id);
        if (deadLetter) links.push({ from: deadLetter, to, kind: "encryption", label: "" });
      } else if (c.kind === "queue" || c.kind === "stream") {
        node("lambda", "event-source-mapping", `${c.name}-${t.name}`, `${c.name} → ${t.name}`, `event-source-mapping:${c.name}-${t.name}`);
        links.push({ from, to, kind: "trigger", label: "triggers" });
      } else if (c.kind === "bus") {
        const ruleName = busRuleName(c.name, t.name);
        const ruleArn = node("events", "rule", `${c.name}/${ruleName}`, ruleName, `rule/${c.name}/${ruleName}`);
        links.push({ from, to: ruleArn, kind: "rule", label: "" });
        links.push({ from: ruleArn, to, kind: "target", label: "" });
      } else {
        const port = networkPort(t);
        links.push(port === null ? { from, to, kind: "uses", label: rule.label } : { from, to, kind: "network", label: `TCP ${port}` });
      }
    }
  }
  return { nodes, links, facts };
}
