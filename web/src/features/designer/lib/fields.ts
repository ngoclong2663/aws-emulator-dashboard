import {
  CACHE_NODE_TYPES,
  DB_CLASSES,
  EFS_LIFECYCLES,
  INSTANCE_TYPES,
  MEMORY_SIZES,
  PRICE_CLASSES,
  RUNTIMES,
  type TComponent,
  type TComponentKind,
  VOLUME_TYPES,
} from "../model/design";

type TOptionValues = Record<string, unknown>;
type TBase = { key: string; label: string; hint?: string; when?: (o: TOptionValues) => boolean };

/** One field of a component's form. `ref` picks another component of the design. */
export type TFieldSpec =
  | (TBase & { type: "select"; options: { value: string; label: string }[]; numeric?: boolean })
  | (TBase & { type: "number"; unit?: string })
  | (TBase & { type: "text"; placeholder?: string; optional?: boolean })
  | (TBase & { type: "check" })
  | (TBase & { type: "ref" });

const list = (values: readonly (string | number)[]) => values.map((v) => ({ value: String(v), label: String(v) }));

export const FIELDS: Record<TComponentKind, TFieldSpec[]> = {
  instance: [
    { key: "instanceType", label: "Instance type", type: "select", options: list(INSTANCE_TYPES) },
    { key: "volumeGb", label: "Volume size", type: "number", unit: "GB" },
    { key: "volumeType", label: "Volume type", type: "select", options: list(VOLUME_TYPES) },
    {
      key: "zone",
      label: "Availability Zone",
      type: "select",
      options: [
        { value: "a", label: "First zone (a)" },
        { value: "b", label: "Second zone (b)" },
      ],
      hint: "Instances in both zones keep serving when one zone fails.",
    },
    { key: "public", label: "Public subnet, with a public IPv4 address", type: "check" },
    { key: "appPort", label: "App port", type: "number", hint: "Where instances and functions that connect to it reach it (TCP)." },
  ],
  balancer: [
    {
      key: "scheme",
      label: "Scheme",
      type: "select",
      options: [
        { value: "internet-facing", label: "Internet-facing" },
        { value: "internal", label: "Internal" },
      ],
    },
    { key: "port", label: "Listener port (HTTP)", type: "number" },
    { key: "targetPort", label: "Target port", type: "number", hint: "The port instances listen on" },
  ],
  database: [
    {
      key: "engine",
      label: "Engine",
      type: "select",
      options: [
        { value: "postgres", label: "PostgreSQL" },
        { value: "mysql", label: "MySQL" },
      ],
    },
    { key: "instanceClass", label: "Instance class", type: "select", options: list(DB_CLASSES) },
    { key: "storageGb", label: "Storage", type: "number", unit: "GB" },
    { key: "multiAz", label: "Multi-AZ: a standby in the second zone", type: "check" },
  ],
  cache: [
    {
      key: "engine",
      label: "Engine",
      type: "select",
      options: [
        { value: "valkey", label: "Valkey" },
        { value: "redis", label: "Redis OSS" },
      ],
    },
    { key: "nodeType", label: "Node type", type: "select", options: list(CACHE_NODE_TYPES) },
    { key: "nodes", label: "Nodes", type: "select", numeric: true, options: list([1, 2, 3]), hint: "2 or 3: a replica takes over if the primary fails" },
  ],
  bucket: [{ key: "versioning", label: "Versioning: keep every version of each object", type: "check" }],
  table: [
    { key: "partitionKey", label: "Partition key", type: "text", placeholder: "id" },
    { key: "sortKey", label: "Sort key", type: "text", optional: true, placeholder: "createdAt" },
    {
      key: "billing",
      label: "Capacity",
      type: "select",
      options: [
        { value: "on-demand", label: "On-demand" },
        { value: "provisioned", label: "Provisioned" },
      ],
    },
    { key: "read", label: "Read capacity units", type: "number", when: (o) => o.billing === "provisioned" },
    { key: "write", label: "Write capacity units", type: "number", when: (o) => o.billing === "provisioned" },
  ],
  queue: [
    { key: "fifo", label: "FIFO: in order, each message once", type: "check" },
    { key: "deadLetter", label: "Dead-letter queue for messages that keep failing", type: "check" },
  ],
  function: [
    {
      key: "runtime",
      label: "Runtime",
      type: "select",
      options: RUNTIMES.map((r) => ({ value: r, label: r.startsWith("nodejs") ? "Node.js 22" : "Python 3.13" })),
    },
    { key: "memoryMb", label: "Memory", type: "select", numeric: true, options: MEMORY_SIZES.map((m) => ({ value: String(m), label: `${m} MB` })) },
    { key: "inVpc", label: "In the VPC (private subnets)", type: "check", hint: "Needed only to reach a database or cache" },
  ],
  bus: [{ key: "source", label: "Event source", type: "text", placeholder: "shop", hint: "Its rules match events with this source" }],
  parameter: [
    { key: "path", label: "Path", type: "text", placeholder: "/shop/db/host" },
    { key: "refersTo", label: "Value", type: "ref" },
    { key: "value", label: "Text", type: "text", optional: true, when: (o) => o.refersTo === null },
  ],
  secret: [],
  group: [
    { key: "instanceType", label: "Instance type", type: "select", options: list(INSTANCE_TYPES) },
    { key: "volumeGb", label: "Volume size", type: "number", unit: "GB" },
    { key: "volumeType", label: "Volume type", type: "select", options: list(VOLUME_TYPES) },
    { key: "min", label: "Minimum instances", type: "number" },
    { key: "desired", label: "Desired instances", type: "number", hint: "How many run now; spread over both zones." },
    { key: "max", label: "Maximum instances", type: "number" },
    { key: "scaleOnCpu", label: "Scale on CPU: target tracking", type: "check" },
    { key: "cpuTarget", label: "Average CPU target", type: "number", unit: "%", when: (o) => o.scaleOnCpu === true, hint: "Instances are added above it and removed below it." },
  ],
  topic: [{ key: "fifo", label: "FIFO: in order, each message once (FIFO queues only)", type: "check" }],
  nat: [{ key: "perZone", label: "One in each zone", type: "check", hint: "Private subnets keep internet access when a zone fails; costs twice as much." }],
  cdn: [
    {
      key: "priceClass",
      label: "Price class",
      type: "select",
      options: PRICE_CLASSES.map((p) => ({
        value: p,
        label: p === "PriceClass_100" ? "North America and Europe" : p === "PriceClass_200" ? "Most regions (no South America, Australia)" : "All edge locations",
      })),
      hint: "Fewer edge locations cost less; viewers far away wait longer.",
    },
  ],
  dns: [
    { key: "domain", label: "Domain", type: "text", placeholder: "shop.example" },
    { key: "record", label: "Record name", type: "text", optional: true, placeholder: "www", hint: "Empty: the domain itself (an alias works at the apex)." },
    {
      key: "routing",
      label: "Routing policy",
      type: "select",
      options: [
        { value: "simple", label: "Simple: one target" },
        { value: "failover", label: "Failover: first target, second when it's unhealthy" },
        { value: "weighted", label: "Weighted: split evenly over the targets" },
      ],
    },
  ],
  api: [
    { key: "throttleRate", label: "Throttling rate", type: "number", unit: "requests/s", hint: "Past it, callers get 429 Too Many Requests." },
    { key: "throttleBurst", label: "Throttling burst", type: "number", unit: "requests" },
  ],
  efs: [
    {
      key: "throughput",
      label: "Throughput mode",
      type: "select",
      options: [
        { value: "elastic", label: "Elastic: paid per GB read and written" },
        { value: "bursting", label: "Bursting: grows with the files stored" },
      ],
    },
    {
      key: "lifecycle",
      label: "Move to Infrequent Access",
      type: "select",
      options: EFS_LIFECYCLES.map((l) => ({ value: l, label: l === "none" ? "Never" : `After ${l} days without access` })),
      hint: "Cheaper storage for files nobody reads; a file moves back on its first read.",
    },
  ],
  stream: [
    {
      key: "mode",
      label: "Capacity mode",
      type: "select",
      options: [
        { value: "on-demand", label: "On-demand: scales itself" },
        { value: "provisioned", label: "Provisioned: a number of shards" },
      ],
    },
    { key: "shards", label: "Shards", type: "number", when: (o) => o.mode === "provisioned", hint: "Each takes 1 MB/s or 1,000 records a second in, and gives 2 MB/s out." },
    { key: "retentionHours", label: "Retention", type: "number", unit: "hours", hint: "24 hours to 365 days (8,760); past 24 hours costs extra." },
  ],
  key: [{ key: "rotation", label: "Rotate the key material every year", type: "check" }],
};

/** What a parameter's value can be: the address of these. */
export const HAS_ADDRESS: Partial<Record<TComponentKind, string>> = {
  balancer: "DNS name",
  database: "host",
  cache: "URL",
  queue: "URL",
  bucket: "name",
  table: "name",
  bus: "name",
  secret: "ARN",
  function: "name",
  topic: "ARN",
  cdn: "domain name",
  api: "URL",
  efs: "ID",
  stream: "name",
  key: "ARN",
};

/** Where the component sits: "Public subnet", "Private subnets, 2 zones", "Outside the VPC". */
export function placementOf(c: TComponent): string {
  switch (c.kind) {
    case "instance":
      return c.options.public ? "Public subnet" : "Private subnet";
    case "balancer":
      return c.options.scheme === "internal" ? "Private subnets, 2 zones" : "Public subnets, 2 zones";
    case "database":
      return c.options.multiAz ? "Private subnets, 2 zones: primary and standby" : "Private subnets, 2 zones";
    case "cache":
      return "Private subnets, 2 zones";
    case "function":
      return c.options.inVpc ? "Private subnets" : "Outside the VPC";
    case "group":
    case "efs":
      return "Private subnets, 2 zones";
    case "nat":
      return c.options.perZone ? "Public subnets, 2 zones" : "Public subnet, first zone";
    case "cdn":
    case "dns":
      return "Global, outside the VPC";
    default:
      return "Outside the VPC";
  }
}

/** The component's options in a line: "t3.micro, 8 GB gp3, public IPv4". */
export function settingsOf(c: TComponent, nameOf: (id: string) => string): string {
  switch (c.kind) {
    case "instance":
      return [c.options.instanceType, `${c.options.volumeGb} GB ${c.options.volumeType}`, c.options.public ? "public IPv4" : "private", `app port ${c.options.appPort}`].join(", ");
    case "balancer":
      return `${c.options.scheme === "internal" ? "Internal" : "Internet-facing"}, :${c.options.port} to :${c.options.targetPort}`;
    case "database":
      return [c.options.engine === "mysql" ? "MySQL" : "PostgreSQL", c.options.instanceClass, `${c.options.storageGb} GB`, ...(c.options.multiAz ? ["Multi-AZ"] : [])].join(", ");
    case "cache":
      return `${c.options.engine === "valkey" ? "Valkey" : "Redis"}, ${c.options.nodes} × ${c.options.nodeType}`;
    case "bucket":
      return c.options.versioning ? "Versioning on" : "Versioning off";
    case "table":
      return [`Key ${c.options.partitionKey}${c.options.sortKey ? ` + ${c.options.sortKey}` : ""}`, c.options.billing === "on-demand" ? "on-demand" : `${c.options.read} RCU, ${c.options.write} WCU`].join(", ");
    case "queue":
      return [c.options.fifo ? "FIFO" : "Standard", ...(c.options.deadLetter ? ["dead-letter queue"] : [])].join(", ");
    case "function":
      return [c.options.runtime, `${c.options.memoryMb} MB`, ...(c.options.inVpc ? ["in the VPC"] : [])].join(", ");
    case "bus":
      return `Source ${c.options.source}`;
    case "parameter":
      return `${c.options.path} = ${c.options.refersTo !== null ? `${nameOf(c.options.refersTo)}'s address` : c.options.value || "(empty)"}`;
    case "secret":
      return "Value set after apply";
    case "group":
      return [`${c.options.min} to ${c.options.max} × ${c.options.instanceType}, ${c.options.desired} now`, `${c.options.volumeGb} GB ${c.options.volumeType}`, c.options.scaleOnCpu ? `CPU target ${c.options.cpuTarget}%` : "fixed size"].join(", ");
    case "topic":
      return c.options.fifo ? "FIFO" : "Standard";
    case "nat":
      return c.options.perZone ? "One in each zone" : "One, in the first zone";
    case "cdn":
      return `${c.options.priceClass.replace("PriceClass_", "Price class ")}, HTTPS`;
    case "dns":
      return `${c.options.record ? `${c.options.record}.` : ""}${c.options.domain}, ${c.options.routing} routing`;
    case "api":
      return `Throttled at ${c.options.throttleRate}/s, burst ${c.options.throttleBurst}`;
    case "efs":
      return [`${c.options.throughput === "elastic" ? "Elastic" : "Bursting"} throughput`, c.options.lifecycle === "none" ? "Standard only" : `Infrequent Access after ${c.options.lifecycle} days`].join(", ");
    case "stream":
      return [c.options.mode === "on-demand" ? "On-demand" : `${c.options.shards} shard${c.options.shards === 1 ? "" : "s"}`, `kept ${c.options.retentionHours} hours`].join(", ");
    case "key":
      return c.options.rotation ? "Rotated every year" : "Not rotated";
  }
}
