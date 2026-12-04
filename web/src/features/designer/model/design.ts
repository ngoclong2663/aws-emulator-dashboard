/**
 * A design: the components a solution architect picks, their options, and which one talks to
 * which. Pure data, kept in the browser and saved as a .json file. The VPC, security groups,
 * IAM roles, listeners and the like are never picked: they follow from the components and the
 * connections (see to-diagram.ts, and later the Terraform).
 */
import { z } from "zod";

export const DESIGN_VERSION = 1;

export const REGIONS = ["us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1", "eu-west-1", "eu-west-2", "eu-central-1", "eu-north-1", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "sa-east-1"] as const;

export const INSTANCE_TYPES = ["t3.micro", "t3.small", "t3.medium", "t3.large", "t4g.micro", "t4g.small", "t4g.medium", "t4g.large", "m7i.large", "m7g.large"] as const;
export const VOLUME_TYPES = ["gp3", "gp2"] as const;
/** A design's two Availability Zones: the region's first and second (us-east-1a, us-east-1b). */
export const ZONES = ["a", "b"] as const;
export const DB_ENGINES = ["postgres", "mysql"] as const;
export const DB_CLASSES = ["db.t3.micro", "db.t3.small", "db.t3.medium", "db.t4g.micro", "db.t4g.small", "db.t4g.medium", "db.m7g.large"] as const;
export const CACHE_ENGINES = ["valkey", "redis"] as const;
export const CACHE_NODE_TYPES = ["cache.t3.micro", "cache.t3.small", "cache.t3.medium", "cache.t4g.micro", "cache.t4g.small", "cache.t4g.medium", "cache.m7g.large"] as const;
export const RUNTIMES = ["nodejs22.x", "python3.13"] as const;
export const MEMORY_SIZES = [128, 256, 512, 1024, 2048] as const;
export const PRICE_CLASSES = ["PriceClass_100", "PriceClass_200", "PriceClass_All"] as const;
export const ROUTING_POLICIES = ["simple", "failover", "weighted"] as const;
export const EFS_THROUGHPUTS = ["elastic", "bursting"] as const;
/** Days without access before a file moves to Infrequent Access; "none" keeps every file in Standard. */
export const EFS_LIFECYCLES = ["none", "7", "30", "90"] as const;
export const STREAM_MODES = ["on-demand", "provisioned"] as const;

/** A domain such as shop.example: two or more lowercase labels. */
const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/u;
/** One DNS label, or empty for the domain itself. */
const LABEL = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)?$/u;

/** Lowercase letters, digits and dashes, starting with a letter and not ending with a dash: valid for every service in the list, S3 buckets included. */
const NAME = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/u;
export const designNameSchema = z.string().min(3, "At least 3 characters").max(32, "At most 32 characters").regex(NAME, "Lowercase letters, digits and dashes; start with a letter");
export const componentNameSchema = z.string().min(3, "At least 3 characters").max(48, "At most 48 characters").regex(NAME, "Lowercase letters, digits and dashes; start with a letter");

const port = z.number({ error: "A number" }).int("A whole number").min(1, "From 1").max(65535, "Up to 65535");
const whole = (min: number, max: number) => z.number({ error: "A number" }).int("A whole number").min(min, `At least ${min}`).max(max, `At most ${max.toLocaleString("en-US")}`);

export const optionSchemas = {
  instance: z.object({
    instanceType: z.enum(INSTANCE_TYPES),
    volumeGb: z.number({ error: "A number" }).int("A whole number").min(8, "At least 8 GB").max(1024, "At most 1,024 GB"),
    volumeType: z.enum(VOLUME_TYPES),
    public: z.boolean(),
    /** Where instances and functions that connect to it reach it. Designs saved before it existed get 8080. */
    appPort: port.default(8080),
    /** The Availability Zone: the region's first (a) or second (b). Designs saved before it existed get a. */
    zone: z.enum(ZONES).default("a"),
  }),
  balancer: z.object({ scheme: z.enum(["internet-facing", "internal"]), port, targetPort: port }),
  database: z.object({
    engine: z.enum(DB_ENGINES),
    instanceClass: z.enum(DB_CLASSES),
    storageGb: z.number({ error: "A number" }).int("A whole number").min(20, "At least 20 GB").max(1000, "At most 1,000 GB"),
    multiAz: z.boolean(),
  }),
  cache: z.object({ engine: z.enum(CACHE_ENGINES), nodeType: z.enum(CACHE_NODE_TYPES), nodes: z.number().int().min(1, "At least 1").max(3, "At most 3") }),
  bucket: z.object({ versioning: z.boolean() }),
  table: z.object({
    partitionKey: z.string().min(1, "Required").max(255).regex(/^[A-Za-z0-9_.-]+$/u, "Letters, digits, _ . -"),
    sortKey: z.string().max(255).regex(/^[A-Za-z0-9_.-]*$/u, "Letters, digits, _ . -"),
    billing: z.enum(["on-demand", "provisioned"]),
    read: z.number({ error: "A number" }).int("A whole number").min(1, "At least 1").max(1000, "At most 1,000"),
    write: z.number({ error: "A number" }).int("A whole number").min(1, "At least 1").max(1000, "At most 1,000"),
  }),
  queue: z.object({ fifo: z.boolean(), deadLetter: z.boolean() }),
  function: z.object({ runtime: z.enum(RUNTIMES), memoryMb: z.literal(MEMORY_SIZES), inVpc: z.boolean() }),
  bus: z.object({ source: z.string().min(1, "Required").max(256).regex(/^[A-Za-z0-9_.-]+$/u, "Letters, digits, _ . -") }),
  parameter: z.object({
    path: z.string().min(2, "Required").max(1011).regex(/^\/[A-Za-z0-9_.\-/]+$/u, "A path such as /shop/db-host"),
    /** What the value is: another component's address (its host, URL or name), or the text in `value`. */
    refersTo: z.string().nullable(),
    value: z.string().max(4096, "At most 4 KB"),
  }),
  secret: z.object({}),
  /** Instances in both private subnets, launched from a template: as many as `desired`, kept between min and max. */
  group: z.object({
    instanceType: z.enum(INSTANCE_TYPES),
    volumeGb: whole(8, 1024),
    volumeType: z.enum(VOLUME_TYPES),
    min: whole(0, 10),
    desired: whole(0, 10),
    max: whole(1, 20),
    /** A target tracking policy on average CPU. */
    scaleOnCpu: z.boolean(),
    cpuTarget: whole(10, 90),
  }),
  topic: z.object({ fifo: z.boolean() }),
  /** One NAT gateway in the first public subnet, or one in each zone. */
  nat: z.object({ perZone: z.boolean() }),
  cdn: z.object({ priceClass: z.enum(PRICE_CLASSES) }),
  /** A public hosted zone for `domain`, and one record name in it for the components it connects to. */
  dns: z.object({
    domain: z.string().min(3, "A domain such as shop.example").max(253).regex(DOMAIN, "A domain such as shop.example"),
    record: z.string().max(63, "At most 63 characters").regex(LABEL, "One label such as www, or empty for the domain itself"),
    routing: z.enum(ROUTING_POLICIES),
  }),
  /** An HTTP API with one stage, $default, deployed on every change. */
  api: z.object({ throttleRate: whole(1, 10000), throttleBurst: whole(0, 5000) }),
  /** An encrypted file system with a mount target in each private subnet. */
  efs: z.object({ throughput: z.enum(EFS_THROUGHPUTS), lifecycle: z.enum(EFS_LIFECYCLES) }),
  /** A Kinesis data stream: on-demand, or `shards` provisioned shards. It keeps records `retentionHours`. */
  stream: z.object({ mode: z.enum(STREAM_MODES), shards: whole(1, 10), retentionHours: whole(24, 8760) }),
  /** A customer managed KMS key, with an alias: what connects to it is encrypted with it. */
  key: z.object({ rotation: z.boolean() }),
} as const;

export type TComponentKind = keyof typeof optionSchemas;
export const COMPONENT_KINDS = Object.keys(optionSchemas) as TComponentKind[];
export type TOptions<K extends TComponentKind = TComponentKind> = z.infer<(typeof optionSchemas)[K]>;

export type TComponent<K extends TComponentKind = TComponentKind> = K extends TComponentKind ? { id: string; kind: K; name: string; options: TOptions<K> } : never;
export type TConnection = { from: string; to: string };
export type TDesign = { version: typeof DESIGN_VERSION; name: string; region: (typeof REGIONS)[number]; components: TComponent[]; connections: TConnection[] };

export const MAX_COMPONENTS = 30;

const componentOf = <K extends TComponentKind>(kind: K) => z.object({ id: z.string().min(1).max(64), kind: z.literal(kind), name: componentNameSchema, options: optionSchemas[kind] });
const componentSchema = z.discriminatedUnion("kind", [
  componentOf("instance"),
  componentOf("balancer"),
  componentOf("database"),
  componentOf("cache"),
  componentOf("bucket"),
  componentOf("table"),
  componentOf("queue"),
  componentOf("function"),
  componentOf("bus"),
  componentOf("parameter"),
  componentOf("secret"),
  componentOf("group"),
  componentOf("topic"),
  componentOf("nat"),
  componentOf("cdn"),
  componentOf("dns"),
  componentOf("api"),
  componentOf("efs"),
  componentOf("stream"),
  componentOf("key"),
]);

/** A design file, as opened from disk: its shape here, what it means in checks.ts. */
export const designSchema = z.object({
  version: z.literal(DESIGN_VERSION),
  name: designNameSchema,
  region: z.enum(REGIONS),
  components: z.array(componentSchema).max(MAX_COMPONENTS, `At most ${MAX_COMPONENTS} components`),
  connections: z.array(z.object({ from: z.string(), to: z.string() })).max(500),
});

/** How each kind reads on the page and in the diagram. */
export const KIND_INFO: Record<TComponentKind, { label: string; service: string; hint: string }> = {
  instance: { label: "EC2 instance", service: "EC2", hint: "A virtual server" },
  balancer: { label: "Application Load Balancer", service: "Load balancing", hint: "HTTP in front of instances or functions" },
  database: { label: "RDS database", service: "RDS", hint: "PostgreSQL or MySQL" },
  cache: { label: "ElastiCache cache", service: "ElastiCache", hint: "Valkey or Redis" },
  bucket: { label: "S3 bucket", service: "S3", hint: "Files" },
  table: { label: "DynamoDB table", service: "DynamoDB", hint: "Key-value items" },
  queue: { label: "SQS queue", service: "SQS", hint: "Messages for workers" },
  function: { label: "Lambda function", service: "Lambda", hint: "Code that runs on events" },
  bus: { label: "EventBridge event bus", service: "EventBridge", hint: "Events routed by rules" },
  parameter: { label: "SSM parameter", service: "Parameter Store", hint: "A setting your app reads" },
  secret: { label: "Secrets Manager secret", service: "Secrets Manager", hint: "A password or key, set after apply" },
  group: { label: "Auto Scaling group", service: "EC2 Auto Scaling", hint: "Instances that replace and scale themselves" },
  topic: { label: "SNS topic", service: "SNS", hint: "Messages fanned out to subscribers" },
  nat: { label: "NAT gateway", service: "VPC", hint: "Internet access out of the private subnets" },
  cdn: { label: "CloudFront distribution", service: "CloudFront", hint: "Caches a bucket or load balancer at the edge" },
  dns: { label: "Route 53 hosted zone", service: "Route 53", hint: "Your domain's records" },
  api: { label: "API Gateway HTTP API", service: "API Gateway", hint: "HTTPS routes to functions" },
  efs: { label: "EFS file system", service: "EFS", hint: "Files shared by instances" },
  stream: { label: "Kinesis data stream", service: "Kinesis", hint: "Records in order, read by functions" },
  key: { label: "KMS key", service: "KMS", hint: "Your own key for the data stores" },
};

export function defaultOptions<K extends TComponentKind>(kind: K, designName: string): TOptions<K> {
  const all: { [P in TComponentKind]: TOptions<P> } = {
    instance: { instanceType: "t3.micro", volumeGb: 8, volumeType: "gp3", public: true, appPort: 8080, zone: "a" },
    balancer: { scheme: "internet-facing", port: 80, targetPort: 80 },
    database: { engine: "postgres", instanceClass: "db.t3.micro", storageGb: 20, multiAz: false },
    cache: { engine: "valkey", nodeType: "cache.t3.micro", nodes: 1 },
    bucket: { versioning: false },
    table: { partitionKey: "id", sortKey: "", billing: "on-demand", read: 5, write: 5 },
    queue: { fifo: false, deadLetter: false },
    function: { runtime: "nodejs22.x", memoryMb: 128, inVpc: false },
    bus: { source: `${designName}.app` },
    parameter: { path: `/${designName}/setting`, refersTo: null, value: "" },
    secret: {},
    group: { instanceType: "t3.micro", volumeGb: 8, volumeType: "gp3", min: 2, desired: 2, max: 4, scaleOnCpu: true, cpuTarget: 50 },
    topic: { fifo: false },
    nat: { perZone: false },
    cdn: { priceClass: "PriceClass_100" },
    dns: { domain: `${designName}.example`, record: "www", routing: "simple" },
    api: { throttleRate: 100, throttleBurst: 50 },
    efs: { throughput: "elastic", lifecycle: "30" },
    stream: { mode: "on-demand", shards: 1, retentionHours: 24 },
    key: { rotation: true },
  };
  return all[kind] as TOptions<K>;
}

/** What a connection from one kind to another means: the line's label, and what the Terraform will make. */
export type TConnectionRule = { label: string; makes: string };

const USES = {
  queue: { label: "sends", makes: "An IAM policy: send messages" },
  table: { label: "reads and writes", makes: "An IAM policy: read and write items" },
  bucket: { label: "reads and writes", makes: "An IAM policy: read and write objects" },
  bus: { label: "puts events", makes: "An IAM policy: put events" },
  parameter: { label: "reads", makes: "An IAM policy: read the parameter" },
  secret: { label: "reads", makes: "An IAM policy: read the secret" },
  database: { label: "", makes: "A security group rule on the engine's port" },
  cache: { label: "", makes: "A security group rule on port 6379" },
  instance: { label: "", makes: "A security group rule on its app port" },
  balancer: { label: "", makes: "A security group rule on its listener port" },
  topic: { label: "publishes", makes: "An IAM policy: publish messages" },
  stream: { label: "puts records", makes: "An IAM policy: put records" },
} as const;
const MOUNTS = { label: "mounts", makes: "Mount targets in both private subnets; a security group rule on NFS (TCP 2049)" };
const ENCRYPTS = { label: "encrypts with", makes: "Encryption at rest with this key; the roles that use it may use the key" };

export const CONNECTIONS: Partial<Record<TComponentKind, Partial<Record<TComponentKind, TConnectionRule>>>> = {
  balancer: {
    instance: { label: "forwards", makes: "A listener, a target group and its attachment; a security group rule" },
    function: { label: "forwards", makes: "A listener, a target group and a Lambda permission" },
    group: { label: "forwards", makes: "A listener and a target group the group registers its instances in; a security group rule" },
  },
  instance: { ...USES, efs: MOUNTS },
  function: USES,
  group: { ...USES, efs: MOUNTS },
  topic: {
    queue: { label: "subscribes", makes: "A subscription (raw messages) and a queue policy for the topic" },
    function: { label: "subscribes", makes: "A subscription and a Lambda permission for the topic" },
  },
  cdn: {
    bucket: { label: "origin", makes: "An origin with origin access control, and a bucket policy that lets only this distribution read" },
    balancer: { label: "origin", makes: "An origin over HTTP on the listener port, not cached" },
  },
  dns: {
    cdn: { label: "alias", makes: "An alias A record to the distribution" },
    balancer: { label: "alias", makes: "An alias A record to the load balancer, with its health" },
  },
  api: { function: { label: "invokes", makes: "A Lambda integration, its routes and a Lambda permission" } },
  queue: { function: { label: "triggers", makes: "An event source mapping; the function's role may receive messages" }, key: ENCRYPTS },
  stream: { function: { label: "triggers", makes: "An event source mapping from the latest record; the function's role may read the stream" }, key: ENCRYPTS },
  bucket: { key: ENCRYPTS },
  table: { key: ENCRYPTS },
  secret: { key: ENCRYPTS },
  database: { key: ENCRYPTS },
  efs: { key: ENCRYPTS },
  bus: {
    queue: { label: "rule", makes: "A rule matching the bus's source, its target and a queue policy" },
    function: { label: "rule", makes: "A rule matching the bus's source, its target and a Lambda permission" },
  },
};

export const connectionRule = (from: TComponentKind, to: TComponentKind): TConnectionRule | null => CONNECTIONS[from]?.[to] ?? null;

/** The port an instance or function that connects to it reaches it on: a database's or cache's engine, an instance's app port, a balancer's listener, NFS for a file system. Null for the rest. */
export function networkPort(c: TComponent): number | null {
  if (c.kind === "database") return c.options.engine === "mysql" ? 3306 : 5432;
  if (c.kind === "cache") return 6379;
  if (c.kind === "efs") return 2049;
  if (c.kind === "instance") return c.options.appPort;
  if (c.kind === "balancer") return c.options.port;
  return null;
}

/** A name not used yet in the design: "shop-queue", then "shop-queue-2". */
export function freeName(design: TDesign, kind: TComponentKind): string {
  const short: Partial<Record<TComponentKind, string>> = { balancer: "lb", database: "db", instance: "web", group: "web-group", efs: "files" };
  const base = `${design.name}-${short[kind] ?? kind}`.slice(0, 44);
  const taken = new Set(design.components.map((c) => c.name));
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** An ID not used yet: "queue-1", "queue-2". IDs never change, names may. */
export function freeId(design: TDesign, kind: TComponentKind): string {
  const taken = new Set(design.components.map((c) => c.id));
  for (let n = 1; ; n++) if (!taken.has(`${kind}-${n}`)) return `${kind}-${n}`;
}

export const emptyDesign = (name: string, region: TDesign["region"]): TDesign => ({ version: DESIGN_VERSION, name, region, components: [], connections: [] });
