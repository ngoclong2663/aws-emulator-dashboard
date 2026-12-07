export type TTagValueCount = { value: string; count: number };
export type TTagSummary = { key: string; values: TTagValueCount[] };

/** A resource with the chosen tag. `service`, `type` and `id` come from its ARN. */
export type TTaggedResource = {
  arn: string;
  service: string;
  type: string;
  id: string;
  /** The `Name` tag, or a name from the ID. */
  name: string;
  /** For VPCs, subnets, security groups, route tables, internet gateways, instances, load balancers, target groups and databases. */
  vpcId: string | null;
  tags: Record<string, string>;
};

/** A tagged resource in the diagram: where it sits, without its tags. */
export type TDiagramNode = Omit<TTaggedResource, "tags"> & {
  /** The subnets an instance, load balancer, database, cache or function in a VPC is in. Sorted. */
  subnetIds: string[];
  /** A subnet's Availability Zone. */
  zone: string | null;
  /** A subnet's route table sends traffic to an internet gateway. */
  public: boolean | null;
};

/**
 * listener: load balancer → target group (label "HTTP :80"). target: target group → its targets, rule → its targets.
 * trigger: queue or stream → function (event source mapping). rule: event bus → rule. network: a security group rule lets one reach the other ("TCP 5432").
 * subscription: topic → queue or function. origin: distribution → bucket or load balancer (the default behaviour's first).
 * alias: hosted zone → what its alias records point to. integration: HTTP API → function ($default's first). member: Auto Scaling group → its instances.
 * encryption: a bucket, queue, table, secret, database, file system or stream → the tagged KMS key it is encrypted with.
 */
export type TDiagramLinkKind = "listener" | "target" | "trigger" | "rule" | "network" | "subscription" | "origin" | "alias" | "integration" | "member" | "encryption";
export type TDiagramLink = { from: string; to: string; kind: TDiagramLinkKind; label: string };
export type TTagDiagram = { nodes: TDiagramNode[]; links: TDiagramLink[] };

/** An IAM policy statement that allows: its actions and resources, as written. */
export type TAllowStatement = { actions: string[]; resources: string[] };

/**
 * What the architecture designer needs to know of a tagged resource to make it a component
 * (GET /tags/design). Roles: the statements of their inline policies, for what a component may use.
 */
export type TDesignFact =
  /** group: the Auto Scaling group that launched it (its aws:autoscaling:groupName tag). */
  | { kind: "instance"; instanceType: string; state: string; publicIp: boolean; volumeGb: number | null; volumeType: string | null; role: string | null; group: string | null }
  | { kind: "balancer"; balancerType: string; scheme: string; dnsName: string; ports: number[] }
  /** priority: the lowest of the listener rules that forward to it; null when only a default action does (or nothing). */
  | { kind: "targetgroup"; targetType: string; port: number | null; priority: number | null }
  | { kind: "database"; engine: string; instanceClass: string; storageGb: number; multiAz: boolean; address: string | null }
  | { kind: "cache"; engine: string; nodeType: string; nodes: number; address: string | null }
  | { kind: "bucket"; versioning: boolean }
  | { kind: "table"; partitionKey: string; sortKey: string | null; onDemand: boolean; read: number; write: number }
  | { kind: "queue"; fifo: boolean; url: string; deadLetterArn: string | null }
  | { kind: "function"; runtime: string | null; memoryMb: number; inVpc: boolean; role: string | null }
  | { kind: "rule"; pattern: string | null }
  | { kind: "parameter"; path: string; type: string; value: string | null }
  | { kind: "secret"; name: string }
  | { kind: "role"; statements: TAllowStatement[] }
  /** From its launch template: type, root volume, the role of its instance profile. cpuTarget: a target tracking policy on average CPU. */
  | { kind: "group"; instanceType: string; volumeGb: number | null; volumeType: string | null; min: number; max: number; desired: number; cpuTarget: number | null; role: string | null }
  | { kind: "topic"; fifo: boolean }
  | { kind: "nat" }
  | { kind: "cdn"; priceClass: string; domainName: string }
  /** Its alias A records, in Route 53's order: name without the final dot, failover role, weight. */
  | { kind: "dns"; domain: string; records: { name: string; failover: string | null; weight: number | null }[] }
  /** The $default stage's throttling. */
  | { kind: "api"; endpoint: string; throttleRate: number | null; throttleBurst: number | null }
  /** throughput: EFS's mode ("elastic", "bursting", "provisioned"). lifecycleDays: its move to Infrequent Access (AFTER_30_DAYS → 30); null without one. */
  | { kind: "efs"; throughput: string; lifecycleDays: number | null }
  /** mode: "on-demand" or "provisioned". shards: the open shards of a provisioned stream; 0 when on-demand (AWS manages them). */
  | { kind: "stream"; mode: string; shards: number; retentionHours: number }
  | { kind: "key"; rotation: boolean };

/** The tagged stack as the designer reads it: the diagram, with what each resource is. `region`: the stack's. */
export type TTagDesign = { region: string; nodes: (TDiagramNode & { fact: TDesignFact | null })[]; links: TDiagramLink[] };

/** A monthly charge of a resource. Decimals are strings, so both APIs give the same digits. */
export type TCostLine = {
  label: string;
  /** "730" hours, "20" GB, "0.000012" GB. */
  quantity: string;
  unit: string;
  /** AWS's price of one unit, as its price list gives it ("0.0104"): the tier the quantity reaches. Null without a price. */
  unitPrice: string | null;
  /** In dollars, rounded to cents ("7.59"). Null without a price. */
  monthly: string | null;
};

/** A price paid per use, not added to the total: "Requests" at "0.0000004" per request. */
export type TCostRate = { label: string; unit: string; unitPrice: string | null };

/** fixed: a monthly charge. use: only paid per use. free: no charge. unpriced: the console doesn't price it. */
export type TCostCharge = "fixed" | "use" | "free" | "unpriced";

/** What one resource costs: its monthly lines and per-use prices. */
export type TCostCharges = {
  charge: TCostCharge;
  lines: TCostLine[];
  perUse: TCostRate[];
  /** The lines that have a price, added up. Null when none has. */
  monthly: string | null;
  note: string | null;
};

export type TCostItem = Omit<TTaggedResource, "tags"> & TCostCharges;

export type TCostProblemCode = "NO_CREDENTIALS" | "NO_PRICES" | "ACCESS_DENIED" | "PRICE_LIST_FAILED";
export type TCostProblem = { code: TCostProblemCode; message: string };
export type TCostSource = "aws" | "saved";

export type TTagCost = {
  /** The stack's region: prices are this region's. */
  region: string;
  currency: "USD";
  hoursPerMonth: number;
  /**
   * "aws": AWS's Price List API, with the API's AWS credentials. "saved": AWS's public price files,
   * saved in prices/<region>.json by `make prices` (no credentials needed). Null: no prices (see
   * `problem`), or nothing needed one.
   */
  source: TCostSource | null;
  /** The day the saved prices were made ("2026-12-04"), when `source` is "saved". */
  savedOn: string | null;
  problem: TCostProblem | null;
  items: TCostItem[];
  /** Every priced monthly line added up. Null without prices. */
  total: string | null;
  /** Monthly lines AWS's price list had no price for. */
  unpriced: number;
};

/** A resource of a design, priced before it exists (POST /cost/estimate): its own ID, no ARN. */
export type TEstimateItem = { id: string; name: string; service: string; type: string } & TCostCharges;

/** The same answer as TTagCost, for resources described by the caller. */
export type TCostEstimate = Omit<TTagCost, "items"> & { items: TEstimateItem[] };

/** What a resource is, as far as its price goes: read from the emulator, or described by a design. */
export type TCostFact =
  | { kind: "instance"; instanceType: string; platform: string; tenancy: string; running: boolean; publicIp: boolean }
  | { kind: "volume"; sizeGb: number; volumeType: string }
  | { kind: "balancer"; balancerType: string; publicZones: number }
  | { kind: "nat" }
  | { kind: "address" }
  | { kind: "database"; instanceClass: string; engine: string; multiAz: boolean; storageGb: number; storageType: string }
  | { kind: "cache"; nodeType: string; engine: string; nodes: number }
  | { kind: "serverless-cache" }
  | { kind: "bucket"; bytes: number }
  | { kind: "table"; bytes: number; onDemand: boolean; read: number; write: number }
  | { kind: "function"; arm: boolean; memoryMb: number }
  | { kind: "queue"; fifo: boolean }
  | { kind: "bus" }
  | { kind: "secret" }
  | { kind: "parameter"; advanced: boolean }
  | { kind: "topic"; fifo: boolean }
  | { kind: "cdn"; priceClass: string }
  | { kind: "dns" }
  | { kind: "api" }
  /** infrequentAccess: a lifecycle policy moves files to Infrequent Access. */
  | { kind: "efs"; throughput: string; infrequentAccess: boolean }
  | { kind: "stream"; mode: string; shards: number; retentionHours: number }
  | { kind: "key"; rotation: boolean };

/** The body of POST /cost/estimate. */
export type TEstimateRequestItem = { id: string; name: string; service: string; type: string; fact: TCostFact | null };
export type TEstimateRequest = { region: string; items: TEstimateRequestItem[] };
