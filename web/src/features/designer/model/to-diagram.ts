/**
 * A design as the nodes and links epic 16's diagram draws for an applied stack, so a design and
 * the stack its Terraform makes give the same picture. What the Terraform would make around the
 * components is here too (VPC, subnets, security groups, target groups, roles…): the layout draws
 * some as groups or lines and lists the rest.
 */
import type { TLayoutInput, TLayoutLink } from "@/features/tags/diagram/layout";
import type { TDiagramNode } from "@/features/tags/types";

import { connectionRule, enginePort, type TComponent, type TDesign } from "./design";

const ACCOUNT = "000000000000";

/** Instances, load balancers, databases, caches, and functions placed in it, need the VPC. */
export const needsVpc = (c: TComponent) => c.kind === "instance" || c.kind === "balancer" || c.kind === "database" || c.kind === "cache" || (c.kind === "function" && c.options.inVpc);

export function designToDiagram(design: TDesign): TLayoutInput {
  const { name: d, region } = design;
  const nodes: TDiagramNode[] = [];
  const links: TLayoutLink[] = [];
  const arnOf = new Map<string, string>();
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
        arnOf.set(c.id, node("ec2", "instance", n, n, `instance/${n}`, inVpc([c.options.public ? publicSubnets[0] : privateSubnets[0]])));
        node("ec2", "volume", `vol-${n}`, n, `volume/vol-${n}`);
        securityGroup(c);
        break;
      case "balancer":
        arnOf.set(c.id, node("elasticloadbalancing", "loadbalancer", `app/${n}/${d}`, n, `loadbalancer/app/${n}/${d}`, inVpc(c.options.scheme === "internal" ? privateSubnets : publicSubnets)));
        node("elasticloadbalancing", "listener", `app/${n}/${d}/http`, `${n} HTTP :${c.options.port}`, `listener/app/${n}/${d}/http`, { vpcId });
        securityGroup(c);
        break;
      case "database":
        arnOf.set(c.id, node("rds", "db", n, n, `db:${n}`, inVpc(privateSubnets)));
        securityGroup(c);
        break;
      case "cache":
        arnOf.set(c.id, node("elasticache", "replicationgroup", n, n, `replicationgroup:${n}`, inVpc(privateSubnets)));
        securityGroup(c);
        break;
      case "bucket":
        arnOf.set(c.id, node("s3", "bucket", n, n, n));
        break;
      case "table":
        arnOf.set(c.id, node("dynamodb", "table", n, n, `table/${n}`));
        break;
      case "queue": {
        const queue = c.options.fifo ? `${n}.fifo` : n;
        arnOf.set(c.id, node("sqs", "queue", queue, queue, queue));
        if (c.options.deadLetter) node("sqs", "queue", `${n}-dlq${c.options.fifo ? ".fifo" : ""}`, `${n}-dlq${c.options.fifo ? ".fifo" : ""}`, `${n}-dlq${c.options.fifo ? ".fifo" : ""}`);
        break;
      }
      case "function":
        arnOf.set(c.id, node("lambda", "function", n, n, `function:${n}`, c.options.inVpc ? inVpc(privateSubnets) : {}));
        if (c.options.inVpc) securityGroup(c);
        node("iam", "role", `${n}-role`, `${n}-role`, `role/${n}-role`);
        break;
      case "bus":
        arnOf.set(c.id, node("events", "event-bus", n, n, `event-bus/${n}`));
        break;
      case "parameter":
        arnOf.set(c.id, node("ssm", "parameter", c.options.path, c.options.path, `parameter${c.options.path}`));
        break;
      case "secret":
        arnOf.set(c.id, node("secretsmanager", "secret", n, n, `secret:${n}`));
        break;
    }
    // An instance that calls AWS services gets a role (its instance profile).
    if (c.kind === "instance" && out(c).some((t) => connectionRule(c.kind, t.kind)?.label)) node("iam", "role", `${n}-role`, `${n}-role`, `role/${n}-role`);
  }

  for (const c of design.components) {
    const from = arnOf.get(c.id) as string;
    for (const t of out(c)) {
      const rule = connectionRule(c.kind, t.kind);
      const to = arnOf.get(t.id);
      if (!rule || !to) continue;
      if (c.kind === "balancer") {
        // Instances share one target group; a Lambda target group holds one function.
        const group = t.kind === "instance" ? `${c.name}-tg` : `${c.name}-${t.name}`.slice(0, 32);
        const groupArn = `arn:aws:elasticloadbalancing:${region}:${ACCOUNT}:targetgroup/${group}/${d}`;
        if (!nodes.some((x) => x.arn === groupArn)) {
          nodes.push({ arn: groupArn, service: "elasticloadbalancing", type: "targetgroup", id: `${group}/${d}`, name: group, vpcId: t.kind === "instance" ? vpcId : null, subnetIds: [], zone: null, public: null });
          links.push({ from, to: groupArn, kind: "listener", label: `HTTP :${c.options.port}` });
        }
        links.push({ from: groupArn, to, kind: "target", label: t.kind === "instance" ? `port ${c.options.targetPort}` : "" });
      } else if (c.kind === "queue") {
        node("lambda", "event-source-mapping", `${c.name}-${t.name}`, `${c.name} → ${t.name}`, `event-source-mapping:${c.name}-${t.name}`);
        links.push({ from, to, kind: "trigger", label: "triggers" });
      } else if (c.kind === "bus") {
        const ruleName = `${c.name}-to-${t.name}`.slice(0, 64);
        const ruleArn = node("events", "rule", `${c.name}/${ruleName}`, ruleName, `rule/${c.name}/${ruleName}`);
        links.push({ from, to: ruleArn, kind: "rule", label: "" });
        links.push({ from: ruleArn, to, kind: "target", label: "" });
      } else {
        const port = enginePort(t);
        links.push(port === null ? { from, to, kind: "uses", label: rule.label } : { from, to, kind: "network", label: `TCP ${port}` });
      }
    }
  }
  return { nodes, links };
}
