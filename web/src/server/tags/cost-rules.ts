/**
 * Pure rules of the cost estimate: what each resource is charged for, which AWS price that is, and
 * the money. Every filter here was checked against AWS's own price files (us-east-1, 2026-11-25):
 * each finds exactly one product. Amounts are integers (bigint), so both APIs give the same cents.
 */

import type { TCostCharge, TCostCharges, TCostFact, TCostLine, TCostProblem, TCostRate, TCostSource, TTaggedResource, TTagCost } from "@/features/tags/types";

import { order } from "./rules";

/** AWS's calculator counts a month as 730 hours. */
export const HOURS_PER_MONTH = 730;

export type { TCostFact };

/** A GetProducts query: TERM_MATCH filters, then the product whose usage type (without its region prefix) starts with `usage`. */
export type TPriceKey = { service: string; filters: [string, string][]; usage: string | null };
/** One price tier: from `begin` up to `end` (null: no end) units, in dollars per unit. */
export type TTier = { begin: string; end: string | null; price: string };
export type TPrice = { tiers: TTier[] };

type TPlannedLine = { label: string; quantity: bigint; unit: string; key: TPriceKey };
type TPlannedRate = { label: string; unit: string; key: TPriceKey };
export type TPlan = { charge: TCostCharge; lines: TPlannedLine[]; perUse: TPlannedRate[]; note: string | null };

export const priceKeyId = (k: TPriceKey) => [k.service, ...k.filters.map(([f, v]) => `${f}=${v}`), k.usage ?? ""].join("|");

// --- Money: quantities in millionths, prices in 10^-10 dollars, amounts in 10^-16 dollars. ---

// BigInt(), not literals: the project compiles for ES2017.
const ZERO = BigInt(0);
const MICRO = BigInt(1_000_000);
const CENT = BigInt(10) ** BigInt(14); // 10^-16 dollars in a cent
const GB = BigInt(2) ** BigInt(30);

/** "0.0104" → 104000000n at `scale` (10^digits). Throws away digits past the scale. */
function toScaled(decimal: string, digits: number): bigint {
  const [whole, fraction = ""] = decimal.trim().split(".");
  return BigInt(`${whole || "0"}${fraction.padEnd(digits, "0").slice(0, digits)}`);
}

/** 7300000n at 6 digits → "7.3": no trailing zeros. */
function fromScaled(value: bigint, digits: number): string {
  const text = value.toString().padStart(digits + 1, "0");
  const whole = text.slice(0, text.length - digits);
  const fraction = text.slice(text.length - digits).replace(/0+$/u, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

const micro = (n: number) => toScaled(String(n), 6);
/** Bytes as GB (2^30 bytes), to the millionth, rounded half up. */
const gbOf = (bytes: number) => (BigInt(bytes) * MICRO + GB / BigInt(2)) / GB;

export const formatCents = (cents: bigint) => `${cents / BigInt(100)}.${(cents % BigInt(100)).toString().padStart(2, "0")}`;

/** AWS's price as it reads, without trailing zeros: "0.0104000000" → "0.0104". */
export const plainPrice = (price: string) => fromScaled(toScaled(price, 10), 10);

const tierBegin = (t: TTier) => toScaled(t.begin, 6);
const tierEnd = (t: TTier) => (t.end === null ? null : toScaled(t.end, 6));

/** The tiered cost of `quantity` (millionths), in cents rounded half up. */
export function centsOf(quantity: bigint, price: TPrice): bigint {
  let total = ZERO;
  for (const tier of price.tiers) {
    const begin = tierBegin(tier);
    const end = tierEnd(tier);
    const top = end === null || quantity < end ? quantity : end;
    if (top > begin) total += (top - begin) * toScaled(tier.price, 10);
  }
  return (total + CENT / BigInt(2)) / CENT;
}

/** The price of the tier `quantity` reaches (the first when it is 0). */
export function marginalPrice(quantity: bigint, price: TPrice): string | null {
  const reached = price.tiers.filter((t) => tierBegin(t) < quantity);
  const tier = reached.at(-1) ?? price.tiers[0];
  return tier ? plainPrice(tier.price) : null;
}

// --- Choosing AWS's product. ---

/** "USE1-PublicIPv4:InUseAddress" → "PublicIPv4:InUseAddress". Only region prefixes: "TS-" or "Outposts-" stay. */
export const withoutRegion = (usageType: string) => usageType.replace(/^(?:[A-Z]{2,4}[0-9]|EU)-/u, "");

type TProductJson = {
  product?: { sku?: string; attributes?: Record<string, string> };
  terms?: { OnDemand?: Record<string, { priceDimensions?: Record<string, { beginRange?: string; endRange?: string; pricePerUnit?: Record<string, string> }> }> };
};

/** From GetProducts' answer (one JSON text per product): the on-demand tiers of the first product (by SKU) with this usage. */
export function choosePrice(priceList: string[], usage: string | null): TPrice | null {
  const products = priceList
    .map((text) => JSON.parse(text) as TProductJson)
    .filter((p) => usage === null || withoutRegion(p.product?.attributes?.usagetype ?? "").startsWith(usage))
    .sort((a, b) => order(a.product?.sku ?? "", b.product?.sku ?? ""));
  for (const p of products) {
    const terms = p.terms?.OnDemand ?? {};
    const term = Object.keys(terms).sort(order)[0];
    if (term === undefined) continue;
    const dimensions = Object.values(terms[term].priceDimensions ?? {});
    const tiers = dimensions
      .filter((d) => d.pricePerUnit?.USD !== undefined)
      .map((d) => ({ begin: d.beginRange ?? "0", end: !d.endRange || d.endRange === "Inf" ? null : d.endRange, price: d.pricePerUnit?.USD ?? "0" }))
      .sort((a, b) => (tierBegin(a) < tierBegin(b) ? -1 : tierBegin(a) > tierBegin(b) ? 1 : 0));
    if (tiers.length) return { tiers };
  }
  return null;
}

// --- Saved prices (prices/<region>.json, written by scripts/prices.py from AWS's public price files). ---

/** One product of a saved price file: only the attributes the price keys filter on. */
export type TSavedProduct = { sku: string; usage: string; attrs: Record<string, string>; tiers: TTier[] };
export type TSavedPrices = {
  version: number;
  region: string;
  /** The day the file was made ("2026-12-04"). */
  savedOn: string;
  /** Not stored per product: true of every product in the file (its region, "AWS Region"). */
  implied: Record<string, string>;
  products: Record<string, TSavedProduct[]>;
};

/**
 * The price GetProducts would give for this key, from a saved file: the products every filter
 * matches, then, as choosePrice, the first by SKU whose usage type starts with `usage`.
 */
export function savedPrice(saved: TSavedPrices, key: TPriceKey): TPrice | null {
  const matches = (saved.products[key.service] ?? []).filter(
    (p) =>
      key.filters.every(([field, value]) => (field in saved.implied ? saved.implied[field] === value : p.attrs[field] === value)) &&
      (key.usage === null || withoutRegion(p.usage).startsWith(key.usage)),
  );
  const first = matches.sort((a, b) => order(a.sku, b.sku)).find((p) => p.tiers.length > 0);
  return first ? { tiers: first.tiers } : null;
}

// --- What each resource is charged for. ---

/** Kinds with no charge of their own. IAM is free too. */
const FREE = new Set([
  "ec2:vpc",
  "ec2:subnet",
  "ec2:security-group",
  "ec2:security-group-rule",
  "ec2:route-table",
  "ec2:internet-gateway",
  "ec2:network-acl",
  "ec2:network-interface",
  "ec2:dhcp-options",
  "ec2:key-pair",
  "elasticloadbalancing:listener",
  "elasticloadbalancing:listener-rule",
  "elasticloadbalancing:targetgroup",
  "lambda:event-source-mapping",
  "events:rule",
  "rds:subgrp",
  "elasticache:subnetgroup",
  "ec2:launch-template",
  "autoscaling:auto-scaling-group",
]);

const ENGINES: Record<string, string> = { postgres: "PostgreSQL", mysql: "MySQL", mariadb: "MariaDB" };
const CACHE_ENGINES: Record<string, string> = { valkey: "Valkey", redis: "Redis", memcached: "Memcached" };
const RDS_STORAGE: Record<string, string> = { gp2: "General Purpose", gp3: "General Purpose-GP3", io1: "Provisioned IOPS", io2: "Provisioned IOPS-IO2", standard: "Magnetic" };
const BALANCERS: Record<string, [string, string]> = {
  application: ["Load Balancer-Application", "Application load balancer"],
  network: ["Load Balancer-Network", "Network load balancer"],
  gateway: ["Load Balancer-Gateway", "Gateway load balancer"],
};

export const NOTES = {
  stopped: "Stopped: no instance hours. Its volumes and addresses still count.",
  host: "Instances on a dedicated host aren't priced.",
  engine: "Only PostgreSQL, MySQL and MariaDB instances are priced.",
  cluster: "Aurora clusters aren't priced yet.",
  serverless: "Serverless caches are paid per use (ECPUs, GB-hours) and aren't priced yet.",
  bucket: "Every object counted as S3 Standard.",
  advanced: "Advanced parameters cost extra and aren't priced.",
  unknown: "The console doesn't price this kind of resource.",
  fifoTopic: "FIFO topics are paid per publish and per GB of payload, which aren't priced yet.",
  topic: "Deliveries to SQS queues and Lambda functions cost nothing more.",
  cdn: "CloudFront is paid per GB out and per request at each edge location, which AWS's regional price files don't hold: not priced.",
  zone: "The hosted zone's monthly charge is in AWS's global price file, not the region's: not added.",
  rotation: "Rotation: the first and the second rotation (a year apart) each add $1 a month; later ones cost nothing. Not added.",
  efsProvisioned: "Provisioned throughput is paid per MB/s-month, which isn't priced.",
} as const;

const hours = (n: number) => BigInt(n * HOURS_PER_MONTH) * MICRO;

/** The monthly charges and per-use prices of one resource, before prices. */
export function planOf(resource: Pick<TTaggedResource, "service" | "type">, fact: TCostFact | undefined, region: string): TPlan {
  const at = (service: string, filters: [string, string][], usage: string | null = null): TPriceKey => ({
    service,
    filters: [["regionCode", region], ["locationType", "AWS Region"], ...filters],
    usage,
  });
  const plan = (lines: TPlannedLine[], perUse: TPlannedRate[] = [], note: string | null = null): TPlan => ({
    charge: lines.length ? "fixed" : perUse.length ? "use" : "free",
    lines,
    perUse,
    note,
  });
  const free = (note: string | null = null): TPlan => ({ charge: "free", lines: [], perUse: [], note });
  const unpriced = (note: string): TPlan => ({ charge: "unpriced", lines: [], perUse: [], note });
  const ipv4 = (label: string, count: number): TPlannedLine => ({
    label,
    quantity: hours(count),
    unit: "hours",
    key: at("AmazonVPC", [["group", "VPCPublicIPv4Address"]], "PublicIPv4:InUseAddress"),
  });

  if (resource.service === "iam") return free();
  if (!fact) {
    if (FREE.has(`${resource.service}:${resource.type}`)) return free();
    if (resource.service === "rds" && resource.type === "cluster") return unpriced(NOTES.cluster);
    return unpriced(NOTES.unknown);
  }
  switch (fact.kind) {
    case "instance": {
      if (fact.tenancy === "Host") return unpriced(NOTES.host);
      const address = fact.publicIp ? [ipv4("Public IPv4 address", 1)] : [];
      if (!fact.running) return plan(address, [], NOTES.stopped);
      const usage = fact.tenancy === "Dedicated" ? "DedicatedUsage:" : "BoxUsage:";
      const filters: [string, string][] = [
        ["instanceType", fact.instanceType],
        ["operatingSystem", fact.platform],
        ["tenancy", fact.tenancy],
        ["preInstalledSw", "NA"],
        ["capacitystatus", "Used"],
        ["licenseModel", "No License required"],
      ];
      return plan([{ label: `${fact.instanceType}, ${fact.platform}`, quantity: hours(1), unit: "hours", key: at("AmazonEC2", filters, usage) }, ...address]);
    }
    case "volume":
      return plan([
        {
          label: `${fact.sizeGb} GB ${fact.volumeType}`,
          quantity: micro(fact.sizeGb),
          unit: "GB-months",
          key: at("AmazonEC2", [["productFamily", "Storage"], ["volumeApiName", fact.volumeType]], "EBS:VolumeUsage"),
        },
      ]);
    case "balancer": {
      const [family, label] = BALANCERS[fact.balancerType] ?? BALANCERS.application;
      const lines = [{ label, quantity: hours(1), unit: "hours", key: at("AWSELB", [["productFamily", family]], "LoadBalancerUsage") }];
      if (fact.publicZones > 0) lines.push(ipv4(`Public IPv4 addresses (${fact.publicZones})`, fact.publicZones));
      return plan(lines, [{ label: "Load balancer capacity units", unit: "LCU-hours", key: at("AWSELB", [["productFamily", family]], "LCUUsage") }]);
    }
    case "nat":
      return plan(
        [{ label: "NAT gateway", quantity: hours(1), unit: "hours", key: at("AmazonEC2", [["productFamily", "NAT Gateway"]], "NatGateway-Hours") }],
        [{ label: "Data processed", unit: "GB", key: at("AmazonEC2", [["productFamily", "NAT Gateway"]], "NatGateway-Bytes") }],
      );
    case "address":
      return plan([ipv4("Public IPv4 address", 1)]);
    case "database": {
      const engine = ENGINES[fact.engine];
      if (!engine) return unpriced(NOTES.engine);
      const deployment = fact.multiAz ? "Multi-AZ" : "Single-AZ";
      const common: [string, string][] = [
        ["databaseEngine", engine],
        ["deploymentOption", deployment],
      ];
      return plan([
        {
          label: `${fact.instanceClass}, ${engine}, ${deployment}`,
          quantity: hours(1),
          unit: "hours",
          key: at("AmazonRDS", [["productFamily", "Database Instance"], ["instanceType", fact.instanceClass], ...common], fact.multiAz ? "Multi-AZUsage:" : "InstanceUsage:"),
        },
        {
          label: `${fact.storageGb} GB ${fact.storageType}`,
          quantity: micro(fact.storageGb),
          unit: "GB-months",
          key: at("AmazonRDS", [["productFamily", "Database Storage"], ...common, ["volumeType", RDS_STORAGE[fact.storageType] ?? fact.storageType]]),
        },
      ]);
    }
    case "cache": {
      const engine = CACHE_ENGINES[fact.engine] ?? fact.engine;
      return plan([
        {
          label: `${fact.nodes} × ${fact.nodeType}, ${engine}`,
          quantity: hours(fact.nodes),
          unit: "node-hours",
          key: at("AmazonElastiCache", [["productFamily", "Cache Instance"], ["instanceType", fact.nodeType], ["cacheEngine", engine]], "NodeUsage:"),
        },
      ]);
    }
    case "serverless-cache":
      return unpriced(NOTES.serverless);
    case "bucket":
      return plan(
        [
          {
            label: "Storage",
            quantity: gbOf(fact.bytes),
            unit: "GB-months",
            key: at("AmazonS3", [["productFamily", "Storage"], ["storageClass", "General Purpose"], ["volumeType", "Standard"]], "TimedStorage-ByteHrs"),
          },
        ],
        [],
        NOTES.bucket,
      );
    case "table": {
      const lines: TPlannedLine[] = [
        {
          label: "Storage",
          quantity: gbOf(fact.bytes),
          unit: "GB-months",
          key: at("AmazonDynamoDB", [["productFamily", "Database Storage"], ["volumeType", "Amazon DynamoDB - Indexed DataStore"]], "TimedStorage-ByteHrs"),
        },
      ];
      if (fact.onDemand) {
        const requests = (group: string, usage: string) => at("AmazonDynamoDB", [["productFamily", "Amazon DynamoDB PayPerRequest Throughput"], ["group", group]], usage);
        return plan(lines, [
          { label: "Read request units", unit: "read request units", key: requests("DDB-ReadUnits", "ReadRequestUnits") },
          { label: "Write request units", unit: "write request units", key: requests("DDB-WriteUnits", "WriteRequestUnits") },
        ]);
      }
      const capacity = (group: string, usage: string) => at("AmazonDynamoDB", [["productFamily", "Provisioned IOPS"], ["group", group]], usage);
      lines.push(
        { label: `${fact.read} read capacity units`, quantity: hours(fact.read), unit: "RCU-hours", key: capacity("DDB-ReadUnits", "ReadCapacityUnit-Hrs") },
        { label: `${fact.write} write capacity units`, quantity: hours(fact.write), unit: "WCU-hours", key: capacity("DDB-WriteUnits", "WriteCapacityUnit-Hrs") },
      );
      return plan(lines);
    }
    case "function": {
      const arm = fact.arm ? "-ARM" : "";
      return plan(
        [],
        [
          { label: "Requests", unit: "requests", key: at("AWSLambda", [["group", `AWS-Lambda-Requests${arm}`]], `Request${arm}`) },
          { label: `Duration (${fact.memoryMb} MB)`, unit: "GB-seconds", key: at("AWSLambda", [["group", `AWS-Lambda-Duration${arm}`]], `Lambda-GB-Second${arm}`) },
        ],
      );
    }
    case "queue":
      return plan(
        [],
        [{ label: "Requests", unit: "requests", key: at("AWSQueueService", [["group", "SQS-APIRequest-Tier1"], ["queueType", fact.fifo ? "FIFO (first-in, first-out)" : "Standard"]]) }],
      );
    case "bus":
      return plan([], [{ label: "Custom events", unit: "events (64 KB)", key: at("AWSEvents", [["eventType", "Custom Event"], ["operation", "PutEvents"]]) }]);
    case "secret":
      return plan(
        [{ label: "Secret", quantity: MICRO, unit: "secret-months", key: at("AWSSecretsManager", [["productFamily", "Secret"]]) }],
        [{ label: "API calls", unit: "API calls", key: at("AWSSecretsManager", [["productFamily", "API Request"]]) }],
      );
    case "parameter":
      return fact.advanced ? unpriced(NOTES.advanced) : free();
    case "topic":
      if (fact.fifo) return unpriced(NOTES.fifoTopic);
      return plan(
        [],
        [{ label: "Publishes (the first million a month are free)", unit: "requests (64 KB)", key: at("AmazonSNS", [["productFamily", "API Request"], ["group", "SNS-Requests-Tier1"]], "Requests-Tier1") }],
        NOTES.topic,
      );
    case "cdn":
      return unpriced(NOTES.cdn);
    case "dns":
      return plan([], [{ label: "DNS queries (alias queries to AWS resources are free)", unit: "queries", key: at("AmazonRoute53", [["productFamily", "DNS Query"]], "DNS-Queries") }], NOTES.zone);
    case "api":
      return plan([], [{ label: "Requests", unit: "requests (512 KB)", key: at("AmazonApiGateway", [["productFamily", "API Calls"], ["operation", "ApiGatewayHttpApi"]], "ApiGatewayHttpRequest") }]);
    case "key":
      // KMS usage types carry the whole region name ("us-east-1-KMS-Keys"): found by family alone.
      return plan(
        [{ label: "Customer managed key", quantity: MICRO, unit: "key-months", key: at("awskms", [["productFamily", "Encryption Key"]]) }],
        [{ label: "Requests (by you and by the services that use the key)", unit: "requests", key: at("awskms", [["productFamily", "API Request"], ["group", "awskms-APIRequest-All"]]) }],
        fact.rotation ? NOTES.rotation : null,
      );
    case "efs": {
      const storage = (label: string, storageClass: string, usage: string): TPlannedRate => ({ label, unit: "GB-months", key: at("AmazonEFS", [["productFamily", "Storage"], ["storageClass", storageClass]], usage) });
      const access = (label: string, operation: string): TPlannedRate => ({
        label,
        unit: "GB",
        key: at("AmazonEFS", [["productFamily", "Storage"], ["storageClass", "EFS Storage"], ["operation", operation]], "ETDataAccess-Bytes"),
      });
      return plan(
        [],
        [
          storage("Standard storage", "General Purpose", "TimedStorage-ByteHrs"),
          ...(fact.infrequentAccess ? [storage("Infrequent Access storage", "Infrequent Access", "IATimedStorage-ByteHrs")] : []),
          ...(fact.throughput === "elastic" ? [access("Elastic throughput: reads", "Read"), access("Elastic throughput: writes", "Write")] : []),
        ],
        fact.throughput === "provisioned" ? NOTES.efsProvisioned : null,
      );
    }
    case "stream": {
      const kinesis = (group: string, usage: string) => at("AmazonKinesis", [["productFamily", "Kinesis Streams"], ["group", group]], usage);
      const extended = fact.retentionHours > 24;
      const longTerm = fact.retentionHours > 168;
      if (fact.mode === "on-demand")
        return plan(
          [{ label: "On-demand stream", quantity: hours(1), unit: "stream-hours", key: kinesis("OnDemand", "OnDemand-StreamHour") }],
          [
            { label: "Data written", unit: "GB", key: kinesis("OnDemand", "OnDemand-BilledIncomingBytes") },
            ...(extended ? [{ label: "Retention past 24 hours, up to 7 days", unit: "GB-months", key: kinesis("OnDemand", "OnDemand-ExtendedRetention-ByteHrs") }] : []),
            ...(longTerm ? [{ label: "Retention past 7 days", unit: "GB-months", key: kinesis("OnDemand", "OnDemand-LongTermRetention-ByteHrs") }] : []),
          ],
        );
      const shards = `${fact.shards} shard${fact.shards === 1 ? "" : "s"}`;
      return plan(
        [
          { label: shards, quantity: hours(fact.shards), unit: "shard-hours", key: kinesis("Provisioned shard hour", "Storage-ShardHour") },
          ...(extended ? [{ label: `Retention past 24 hours, up to 7 days (${shards})`, quantity: hours(fact.shards), unit: "shard-hours", key: kinesis("Addon shard hour", "Extended-ShardHour") }] : []),
        ],
        [
          { label: "PUT payload units", unit: "units (25 KB)", key: kinesis("Payload Units", "PutRequestPayloadUnits") },
          ...(longTerm ? [{ label: "Retention past 7 days", unit: "GB-months", key: kinesis("Long-term Data Retention GB-month", "LongTermRetention-ByteHrs") }] : []),
        ],
      );
    }
  }
}

/** Every price the plans need, once each. */
export function keysOf(plans: TPlan[]): TPriceKey[] {
  const keys = new Map<string, TPriceKey>();
  for (const p of plans) for (const x of [...p.lines, ...p.perUse]) keys.set(priceKeyId(x.key), x.key);
  return [...keys.values()];
}

type TResource = Omit<TTaggedResource, "tags">;
type TPrices = Map<string, TPrice | null> | null;
/** Where the prices came from: AWS's Price List API, or a saved file of AWS's public prices (and its day). */
export type TPriceOrigin = { source: TCostSource; savedOn: string | null };

/** One resource's charges with AWS's prices; `missing` counts monthly lines without a price. */
function chargesOf(plan: TPlan, prices: TPrices): { charges: TCostCharges; cents: bigint | null; missing: number } {
  let sum: bigint | null = null;
  let missing = 0;
  const lines: TCostLine[] = plan.lines.map((l) => {
    const price = prices?.get(priceKeyId(l.key)) ?? null;
    if (prices && !price) missing += 1;
    const cents = price ? centsOf(l.quantity, price) : null;
    if (cents !== null) sum = (sum ?? ZERO) + cents;
    return {
      label: l.label,
      quantity: fromScaled(l.quantity, 6),
      unit: l.unit,
      unitPrice: price ? marginalPrice(l.quantity, price) : null,
      monthly: cents === null ? null : formatCents(cents),
    };
  });
  const perUse: TCostRate[] = plan.perUse.map((r) => {
    const price = prices?.get(priceKeyId(r.key)) ?? null;
    // The first tier that costs something: SNS gives its first million publishes free.
    const tier = price?.tiers.find((t) => toScaled(t.price, 10) > ZERO) ?? price?.tiers[0];
    return { label: r.label, unit: r.unit, unitPrice: tier ? plainPrice(tier.price) : null };
  });
  const cents: bigint | null = sum;
  return { charges: { charge: plan.charge, lines, perUse, monthly: cents === null ? null : formatCents(cents), note: plan.note }, cents, missing };
}

/**
 * Resources' charges and their total (`prices` null: none to be had; empty when nothing needed
 * one, so nothing was asked of AWS).
 */
export function priced<TItem>(items: TItem[], plans: TPlan[], prices: TPrices, region: string, problem: TCostProblem | null, origin: TPriceOrigin) {
  let total = ZERO;
  let unpriced = 0;
  const out = items.map((item, i) => {
    const { charges, cents, missing } = chargesOf(plans[i], prices);
    if (cents !== null) total += cents;
    unpriced += missing;
    return { ...item, ...charges };
  });
  return {
    region,
    currency: "USD" as const,
    hoursPerMonth: HOURS_PER_MONTH,
    source: prices && prices.size > 0 ? origin.source : null,
    savedOn: prices && prices.size > 0 && origin.source === "saved" ? origin.savedOn : null,
    problem,
    items: out,
    total: prices ? formatCents(total) : null,
    unpriced,
  };
}

/** The estimate of tagged resources. */
export function estimate(resources: TResource[], plans: TPlan[], prices: TPrices, region: string, problem: TCostProblem | null, origin: TPriceOrigin): TTagCost {
  return priced(resources, plans, prices, region, problem, origin);
}
