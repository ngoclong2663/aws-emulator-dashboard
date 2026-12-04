/**
 * A tagged stack (GET /tags/design) back as a design: each resource the designer knows becomes a
 * component, and the links between them connections. What the design's Terraform makes around
 * the components (VPC, security groups, roles, target groups, rules…) is folded in; what a design
 * can't hold is listed and left out; what had to change is said in a note.
 */
import type { TDesignFact, TTagDesign } from "@/features/tags/types";

import {
  CACHE_NODE_TYPES,
  connectionRule,
  DB_CLASSES,
  DESIGN_VERSION,
  EFS_LIFECYCLES,
  INSTANCE_TYPES,
  MAX_COMPONENTS,
  MEMORY_SIZES,
  PRICE_CLASSES,
  REGIONS,
  type TComponent,
  type TComponentKind,
  type TConnection,
  type TDesign,
  VOLUME_TYPES,
} from "./design";

type TNode = TTagDesign["nodes"][number];
type TFactOf<K extends TDesignFact["kind"]> = Extract<TDesignFact, { kind: K }>;

export type TLeftOut = { name: string; what: string; why: string };
export type TFromTag = { design: TDesign; leftOut: TLeftOut[]; notes: string[]; folded: number };

/** What the design's Terraform makes around its components: folded in, not listed. */
const MADE_AROUND = new Set([
  "ec2|vpc",
  "ec2|subnet",
  "ec2|internet-gateway",
  "ec2|route-table",
  "ec2|security-group",
  "ec2|volume",
  "elasticloadbalancing|targetgroup",
  "elasticloadbalancing|listener",
  "elasticloadbalancing|listener-rule",
  "lambda|event-source-mapping",
  "ec2|launch-template",
]);

/** What may connect to an instance: other instances and functions (not the balancer in front of it). */
const CALLERS = new Set(["instance", "function"]);

const KIND_ORDER: TComponentKind[] = ["dns", "cdn", "api", "balancer", "instance", "group", "database", "cache", "efs", "bucket", "table", "queue", "topic", "stream", "function", "bus", "nat", "parameter", "secret", "key"];

/** What may be encrypted with a key. */
const ENCRYPTED = new Set(["bucket", "queue", "table", "secret", "database", "efs", "stream"]);

/** Labels that order a component's links as its Terraform would: the default origin, the primary record, the $default route first. */
const FIRST_LABELS = new Set(["default", "primary", "$default"]);
const byLabel = (a: { label: string }, b: { label: string }) => Number(FIRST_LABELS.has(b.label)) - Number(FIRST_LABELS.has(a.label)) || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0);

/** A valid component name from any AWS name: lowercase letters, digits and dashes, 3 to 48, starting with a letter. */
export function componentName(raw: string, kind: string): string {
  let n = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/^[^a-z]+/u, "")
    .replace(/-+$/u, "");
  if (n.length < 3) n = `${kind}-${n}`.replace(/-+$/u, "");
  return n.slice(0, 48).replace(/-+$/u, "");
}

/** A design name from a tag value: 3 to 32 characters. */
export const designNameFrom = (value: string) => {
  const n = componentName(value, "stack").slice(0, 32).replace(/-+$/u, "");
  return n.length >= 3 ? n : "stack";
};

const closest = (value: number, list: readonly number[]) => list.reduce((best, x) => (Math.abs(x - value) < Math.abs(best - value) ? x : best), list[0] as number);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

/** A source of a rule's pattern: {"source": ["shop"]} → "shop". Null when there is none; `more` when it matches on more. */
function sourceOf(pattern: string | null): { source: string | null; more: boolean } {
  try {
    const p = JSON.parse(pattern ?? "null") as Record<string, unknown> | null;
    if (!p || typeof p !== "object") return { source: null, more: false };
    const list = Array.isArray(p.source) ? p.source.filter((s): s is string => typeof s === "string") : [];
    return { source: list[0] ?? null, more: list.length > 1 || Object.keys(p).some((k) => k !== "source") };
  } catch {
    return { source: null, more: false };
  }
}

export function tagToDesign(stack: TTagDesign, name: string): TFromTag {
  const nodes = stack.nodes;
  const byArn = new Map(nodes.map((n) => [n.arn, n]));
  const fact = <K extends TDesignFact["kind"]>(n: TNode | undefined, kind: K) => (n?.fact?.kind === kind ? (n.fact as TFactOf<K>) : null);
  const notes: string[] = [];
  const leftOut: TLeftOut[] = [];
  const out = (from: string, kind: string) => stack.links.filter((l) => l.from === from && l.kind === kind).map((l) => l.to);
  // An instance's zone is its subnet's: only subnets carry one.
  const subnetZones = new Map(nodes.filter((n) => n.service === "ec2" && n.type === "subnet").map((n) => [n.id, n.zone]));

  // Queues that are another tagged queue's dead-letter queue are made by that queue's option.
  const deadLetters = new Set(nodes.flatMap((n) => fact(n, "queue")?.deadLetterArn ?? []).filter((arn) => byArn.has(arn)));
  // Roles of instances, groups and functions give their access; others are left out below.
  const computeRoles = new Set(nodes.flatMap((n) => fact(n, "instance")?.role ?? fact(n, "function")?.role ?? fact(n, "group")?.role ?? []));
  // Instances an Auto Scaling group of the stack launched are the group's.
  const groupNames = new Set(nodes.filter((n) => n.service === "autoscaling" && n.type === "auto-scaling-group").map((n) => n.id));
  // NAT gateways are one component (one in each zone or not); their Elastic IPs are theirs.
  const nats = nodes.filter((n) => n.service === "ec2" && n.type === "natgateway");
  // Rules from a tagged bus to a tagged queue or function are the bus's connections.
  const busRules = new Set(
    nodes.filter((n) => n.service === "events" && n.type === "event-bus").flatMap((bus) => out(bus.arn, "rule").filter((rule) => out(rule, "target").some((t) => byArn.get(t)?.service === "sqs" || byArn.get(t)?.service === "lambda"))),
  );

  // --- Components
  type TMade = { component: TComponent; node: TNode };
  const made: TMade[] = [];
  const taken = new Set<string>();
  const unique = (base: string) => {
    let n = base;
    for (let i = 2; taken.has(n); i++) n = `${base.slice(0, 48 - String(i).length - 1).replace(/-+$/u, "")}-${i}`;
    taken.add(n);
    return n;
  };
  const counters = new Map<string, number>();
  const add = (node: TNode, kind: TComponentKind, rawName: string, options: TComponent["options"]) => {
    const count = (counters.get(kind) ?? 0) + 1;
    counters.set(kind, count);
    const base = componentName(rawName, kind);
    const component = { id: `${kind}-${count}`, kind, name: unique(base), options } as TComponent;
    if (component.name !== base) notes.push(`${node.name}: another component is named ${base}, so this one is ${component.name}; its Terraform would make it under that name.`);
    made.push({ component, node });
  };
  const skip = (node: TNode, why: string) => {
    leftOut.push({ name: node.name, what: `${node.service} ${node.type}`, why });
  };

  for (const n of nodes) {
    const key = `${n.service}|${n.type}`;
    if (MADE_AROUND.has(key)) continue;
    if (n.service === "sqs" && deadLetters.has(n.arn)) continue;
    if (n.service === "events" && n.type === "rule" && busRules.has(n.arn)) continue;
    if (n.service === "iam" && n.type === "role" && computeRoles.has(n.id)) continue;
    if (n.service === "ec2" && n.type === "elastic-ip" && nats.length) continue;
    const f = n.fact;
    if (f?.kind === "instance" && f.group !== null && groupNames.has(f.group)) continue;
    if (f?.kind === "instance" && (f.state === "terminated" || f.state === "shutting-down")) {
      skip(n, "Terminated: EC2 still lists it for a while, but it is no longer part of the stack.");
      continue;
    }
    switch (f?.kind) {
      case "instance": {
        const known = (INSTANCE_TYPES as readonly string[]).includes(f.instanceType);
        const inbound = stack.links.filter((l) => l.to === n.arn && l.kind === "network");
        if (!known) notes.push(`${n.name}: ${f.instanceType} isn't in the designer's list of instance types, so t3.micro is used.`);
        add(n, "instance", n.name, {
          instanceType: known ? (f.instanceType as (typeof INSTANCE_TYPES)[number]) : "t3.micro",
          volumeGb: clamp(f.volumeGb ?? 8, 8, 1024),
          volumeType: (VOLUME_TYPES as readonly string[]).includes(f.volumeType ?? "") ? (f.volumeType as (typeof VOLUME_TYPES)[number]) : "gp3",
          public: f.publicIp,
          // The port an instance or function that connects to it is let in on (TCP 8080), else the one a balancer forwards to, else 8080.
          appPort: Number(/^TCP (\d+)$/u.exec((inbound.find((l) => CALLERS.has(byArn.get(l.from)?.type ?? "")) ?? inbound[0])?.label ?? "")?.[1] ?? 8080),
          // The region's second zone is b; any other is a (designs have two).
          zone: (n.zone ?? subnetZones.get(n.subnetIds[0] ?? "")) === `${stack.region}b` ? "b" : "a",
        });
        break;
      }
      case "balancer": {
        if (f.balancerType !== "application") {
          skip(n, "Designs make Application Load Balancers only.");
          break;
        }
        // The instances' target group gives the port they listen on.
        const groups = out(n.arn, "listener").map((arn) => fact(byArn.get(arn), "targetgroup"));
        const targetPort = groups.find((g) => g?.targetType === "instance")?.port ?? 80;
        if (f.ports.length > 1) notes.push(`${n.name}: listeners on ports ${f.ports.join(", ")}; the design keeps ${f.ports[0]}.`);
        add(n, "balancer", n.name, { scheme: f.scheme === "internal" ? "internal" : "internet-facing", port: f.ports[0] ?? 80, targetPort });
        break;
      }
      case "database": {
        if (f.engine !== "postgres" && f.engine !== "mysql") {
          skip(n, `Designs make PostgreSQL and MySQL databases; this is ${f.engine}.`);
          break;
        }
        const known = (DB_CLASSES as readonly string[]).includes(f.instanceClass);
        if (!known) notes.push(`${n.name}: ${f.instanceClass} isn't in the designer's list, so db.t3.micro is used.`);
        add(n, "database", n.name, {
          engine: f.engine,
          instanceClass: known ? (f.instanceClass as (typeof DB_CLASSES)[number]) : "db.t3.micro",
          storageGb: clamp(f.storageGb, 20, 1000),
          multiAz: f.multiAz,
        });
        break;
      }
      case "cache": {
        const known = (CACHE_NODE_TYPES as readonly string[]).includes(f.nodeType);
        if (!known) notes.push(`${n.name}: ${f.nodeType} isn't in the designer's list, so cache.t3.micro is used.`);
        if (f.nodes > 3) notes.push(`${n.name}: ${f.nodes} nodes; a design has at most 3.`);
        add(n, "cache", n.name, {
          engine: f.engine === "valkey" ? "valkey" : "redis",
          nodeType: known ? (f.nodeType as (typeof CACHE_NODE_TYPES)[number]) : "cache.t3.micro",
          nodes: clamp(f.nodes, 1, 3),
        });
        break;
      }
      case "bucket":
        add(n, "bucket", n.id, { versioning: f.versioning });
        break;
      case "table":
        add(n, "table", n.id, {
          partitionKey: f.partitionKey || "id",
          sortKey: f.sortKey ?? "",
          billing: f.onDemand ? "on-demand" : "provisioned",
          read: f.onDemand ? 5 : clamp(f.read, 1, 1000),
          write: f.onDemand ? 5 : clamp(f.write, 1, 1000),
        });
        break;
      case "queue":
        add(n, "queue", n.id.replace(/\.fifo$/u, ""), { fifo: f.fifo, deadLetter: f.deadLetterArn !== null });
        break;
      case "function": {
        const runtime = f.runtime?.startsWith("python") ? "python3.13" : "nodejs22.x";
        if (f.runtime !== runtime) notes.push(`${n.name}: runtime ${f.runtime ?? "a container image"} becomes ${runtime}, with placeholder code.`);
        add(n, "function", n.id, { runtime, memoryMb: closest(f.memoryMb, MEMORY_SIZES) as (typeof MEMORY_SIZES)[number], inVpc: f.inVpc });
        break;
      }
      case "parameter": {
        if (/^\/(aws|ssm)(\/|$)/iu.test(f.path)) {
          skip(n, "Paths under /aws and /ssm are kept by AWS.");
          break;
        }
        if (f.value === null) notes.push(`${n.name}: a SecureString's value isn't read; write it on the Design tab.`);
        // Its Name tag (a design's Terraform sets it), else the path.
        add(n, "parameter", n.name !== n.id && n.name !== f.path ? n.name : f.path.replace(/^\//u, "").replaceAll("/", "-"), { path: f.path, refersTo: null, value: f.value ?? "" });
        break;
      }
      case "secret":
        add(n, "secret", f.name, {});
        break;
      case "group": {
        const known = (INSTANCE_TYPES as readonly string[]).includes(f.instanceType);
        if (!known) notes.push(`${n.name}: ${f.instanceType || "its launch template's type"} isn't in the designer's list of instance types, so t3.micro is used.`);
        const min = clamp(f.min, 0, 10);
        const max = clamp(f.max, 1, 20);
        add(n, "group", n.name, {
          instanceType: known ? (f.instanceType as (typeof INSTANCE_TYPES)[number]) : "t3.micro",
          volumeGb: clamp(f.volumeGb ?? 8, 8, 1024),
          volumeType: (VOLUME_TYPES as readonly string[]).includes(f.volumeType ?? "") ? (f.volumeType as (typeof VOLUME_TYPES)[number]) : "gp3",
          min,
          desired: clamp(f.desired, min, Math.min(max, 10)),
          max,
          scaleOnCpu: f.cpuTarget !== null,
          cpuTarget: clamp(f.cpuTarget ?? 50, 10, 90),
        });
        break;
      }
      case "topic":
        add(n, "topic", n.id.replace(/\.fifo$/u, ""), { fifo: f.fifo });
        break;
      case "nat": {
        // One component for all of them: the first (by name) names it, without its -a or -b.
        if (n !== [...nats].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))[0]) break;
        if (nats.length > 2) notes.push(`${nats.length} NAT gateways: a design has one, or one in each of its two zones.`);
        add(n, "nat", n.name.replace(/-[ab]$/u, ""), { perZone: nats.length >= 2 });
        break;
      }
      case "cdn": {
        const known = (PRICE_CLASSES as readonly string[]).includes(f.priceClass);
        if (!known) notes.push(`${n.name}: price class ${f.priceClass} becomes PriceClass_All.`);
        add(n, "cdn", n.name, { priceClass: known ? (f.priceClass as (typeof PRICE_CLASSES)[number]) : "PriceClass_All" });
        break;
      }
      case "dns": {
        const names = [...new Set(f.records.map((r) => r.name))];
        if (names.length > 1) notes.push(`${n.name}: alias records for ${names.join(", ")}; a design has one record name, so it keeps ${names[0]}.`);
        const first = names[0] ?? `www.${f.domain}`;
        const record = first === f.domain ? "" : first.endsWith(`.${f.domain}`) ? first.slice(0, -f.domain.length - 1) : "www";
        const routing = f.records.some((r) => r.failover) ? "failover" : f.records.some((r) => r.weight !== null) ? "weighted" : "simple";
        add(n, "dns", n.name, { domain: f.domain, record: record.includes(".") ? record.replaceAll(".", "-") : record, routing });
        break;
      }
      case "api":
        if (f.throttleRate === null || f.throttleBurst === null) notes.push(`${n.name}: its $default stage sets no throttling; the design throttles at 100 requests a second.`);
        add(n, "api", n.name, { throttleRate: clamp(f.throttleRate ?? 100, 1, 10000), throttleBurst: clamp(f.throttleBurst ?? 50, 0, 5000) });
        break;
      case "efs": {
        if (f.throughput !== "elastic" && f.throughput !== "bursting") notes.push(`${n.name}: ${f.throughput} throughput becomes bursting.`);
        // The closest of the designer's choices: 7, 30 or 90 days.
        const days = f.lifecycleDays === null ? null : closest(f.lifecycleDays, [7, 30, 90]);
        if (f.lifecycleDays !== null && days !== f.lifecycleDays) notes.push(`${n.name}: files move to Infrequent Access after ${f.lifecycleDays} days; the design says ${days}.`);
        add(n, "efs", n.name, { throughput: f.throughput === "elastic" ? "elastic" : "bursting", lifecycle: days === null ? "none" : (String(days) as (typeof EFS_LIFECYCLES)[number]) });
        break;
      }
      case "stream": {
        const provisioned = f.mode === "provisioned";
        if (provisioned && f.shards > 10) notes.push(`${n.name}: ${f.shards} shards; a design has at most 10.`);
        add(n, "stream", n.id, { mode: provisioned ? "provisioned" : "on-demand", shards: provisioned ? clamp(f.shards, 1, 10) : 1, retentionHours: clamp(f.retentionHours, 24, 8760) });
        break;
      }
      case "key":
        add(n, "key", n.name, { rotation: f.rotation });
        break;
      default:
        if (n.service === "events" && n.type === "event-bus") add(n, "bus", n.id, { source: name });
        else skip(n, n.service === "iam" && n.type === "role" ? "No instance or function of the stack uses this role." : "Designs don't make this kind of resource.");
    }
  }

  // At most MAX_COMPONENTS, in the designer's order.
  made.sort((a, b) => KIND_ORDER.indexOf(a.component.kind) - KIND_ORDER.indexOf(b.component.kind) || (a.component.name < b.component.name ? -1 : 1));
  for (const extra of made.splice(MAX_COMPONENTS)) leftOut.push({ name: extra.node.name, what: `${extra.node.service} ${extra.node.type}`, why: `A design holds at most ${MAX_COMPONENTS} components.` });
  const idOf = new Map(made.map((m) => [m.node.arn, m.component.id]));
  const componentOf = new Map(made.map((m) => [m.component.id, m.component]));

  // --- Connections
  const connections: TConnection[] = [];
  const connect = (fromArn: string, toArn: string) => {
    const from = idOf.get(fromArn);
    const to = idOf.get(toArn);
    if (!from || !to || from === to) return;
    const a = componentOf.get(from) as TComponent;
    const b = componentOf.get(to) as TComponent;
    if (!connectionRule(a.kind, b.kind) || connections.some((k) => k.from === from && k.to === to)) return;
    connections.push({ from, to });
  };
  for (const { component: c, node } of made) {
    if (c.kind === "balancer") {
      // The default action's group first, then by rule priority: the order the design's Terraform gives them.
      const priority = (arn: string) => fact(byArn.get(arn), "targetgroup")?.priority ?? -1;
      const groups = [...new Set(out(node.arn, "listener"))].sort((a, b) => priority(a) - priority(b));
      for (const group of groups) for (const target of out(group, "target")) connect(node.arn, target);
    }
    if (c.kind === "queue" || c.kind === "stream") for (const fn of out(node.arn, "trigger")) connect(node.arn, fn);
    if (ENCRYPTED.has(c.kind)) for (const key of out(node.arn, "encryption")) connect(node.arn, key);
    if (c.kind === "topic") for (const t of out(node.arn, "subscription")) connect(node.arn, t);
    // In the order their labels give: the default origin, the primary record, the $default route first.
    const ordered = (kind: string) => stack.links.filter((l) => l.from === node.arn && l.kind === kind).sort(byLabel);
    if (c.kind === "cdn") for (const l of ordered("origin")) connect(node.arn, l.to);
    if (c.kind === "dns") for (const l of ordered("alias")) connect(node.arn, l.to);
    if (c.kind === "api") for (const l of ordered("integration")) connect(node.arn, l.to);
    if (c.kind === "bus") {
      const sources = new Set<string>();
      for (const rule of out(node.arn, "rule")) {
        const { source, more } = sourceOf(fact(byArn.get(rule), "rule")?.pattern ?? null);
        if (source) sources.add(source);
        if (more) notes.push(`${byArn.get(rule)?.name ?? rule}: the rule matches on more than the source; a design's rules match the source only.`);
        for (const target of out(rule, "target")) connect(node.arn, target);
      }
      const [first, ...others] = [...sources];
      if (first) (c.options as { source: string }).source = first;
      if (others.length) notes.push(`${c.name}: its rules match the sources ${[first, ...others].join(", ")}; the design keeps ${first}.`);
    }
    if (c.kind === "instance" || c.kind === "function" || c.kind === "group")
      for (const to of out(node.arn, "network")) if (["database", "cache", "instance", "balancer", "efs"].includes(componentOf.get(idOf.get(to) ?? "")?.kind ?? "")) connect(node.arn, to);
  }

  // Access: the statements of each instance's or function's role, matched to the components' ARNs.
  const roleNodes = new Map(nodes.filter((n) => n.service === "iam" && n.type === "role").map((n) => [n.id, n]));
  for (const { component: c, node } of made) {
    if (c.kind !== "instance" && c.kind !== "function" && c.kind !== "group") continue;
    const roleName = fact(node, "instance")?.role ?? fact(node, "function")?.role ?? fact(node, "group")?.role ?? null;
    if (!roleName) continue;
    const statements = fact(roleNodes.get(roleName), "role")?.statements;
    if (!statements) {
      notes.push(`${c.name}: its role ${roleName} isn't tagged, so what it may use wasn't read.`);
      continue;
    }
    // In the order of the statements, so the design's Terraform writes the same policy back.
    const uses: { arn: string; at: number }[] = [];
    for (const { component: t, node: target } of made) {
      if (!["queue", "table", "bucket", "bus", "parameter", "secret", "topic", "stream"].includes(t.kind)) continue;
      const covers = (resource: string) => resource === target.arn || resource === `${target.arn}/*` || resource === `${target.arn}/index/*`;
      const at = statements.findIndex((s) => s.resources.some(covers));
      if (at === -1) continue;
      const actions = statements.filter((s) => s.resources.some(covers)).flatMap((s) => s.actions);
      // Only sending makes a connection to a queue: reading the queue that triggers it is the trigger.
      if (t.kind === "queue" && !actions.includes("sqs:SendMessage") && !actions.includes("sqs:*")) continue;
      // Only putting makes a connection to a stream: reading the stream that triggers it is the trigger.
      if (t.kind === "stream" && !actions.some((a) => a === "kinesis:PutRecord" || a === "kinesis:PutRecords" || a === "kinesis:*")) continue;
      uses.push({ arn: target.arn, at });
    }
    for (const u of uses.sort((a, b) => a.at - b.at)) connect(node.arn, u.arn);
  }

  // A parameter whose value is another component's address refers to it.
  const addressOf = (m: TMade): string | null => {
    const f = m.node.fact;
    switch (f?.kind) {
      case "balancer":
        return f.dnsName;
      case "database":
        return f.address;
      case "cache":
        return f.address ? `redis://${f.address}:6379` : null;
      case "queue":
        return f.url;
      case "secret":
      case "topic":
      case "key":
        return m.node.arn;
      case "cdn":
        return f.domainName;
      case "api":
        return f.endpoint;
      default:
        return ["bucket", "table", "bus", "function", "efs", "stream"].includes(m.component.kind) ? m.node.id : null;
    }
  };
  for (const { component: c } of made) {
    if (c.kind !== "parameter" || c.options.value === "") continue;
    const target = made.find((m) => m.component.id !== c.id && addressOf(m) === c.options.value);
    if (target) c.options = { ...c.options, refersTo: target.component.id, value: "" };
  }

  const region = (REGIONS as readonly string[]).includes(stack.region) ? (stack.region as TDesign["region"]) : "us-east-1";
  return {
    design: { version: DESIGN_VERSION, name, region, components: made.map((m) => m.component), connections },
    leftOut: leftOut.sort((a, b) => (a.what < b.what ? -1 : a.what > b.what ? 1 : a.name < b.name ? -1 : 1)),
    notes,
    folded: nodes.length - made.length - leftOut.length,
  };
}
