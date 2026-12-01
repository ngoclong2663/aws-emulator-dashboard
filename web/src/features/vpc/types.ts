/** Shapes returned by `/api/v1/vpc/...`. Mirrors the contract in pdm/epic7_vpc_viewer. */

export type TVpcSummary = { id: string; name: string | null; cidrs: string[]; isDefault: boolean; state: string; subnetCount: number };

/** From the subnet's active default route: internet gateway, anything else, or none. */
export type TSubnetKind = "public" | "private" | "isolated";

export type TSubnet = {
  id: string;
  name: string | null;
  cidr: string;
  availabilityZone: string;
  availableIps: number;
  autoAssignPublicIp: boolean;
  kind: TSubnetKind;
  routeTableId: string | null;
  /** False: no association of its own, so it uses the main route table. */
  explicitRouteTable: boolean;
};

export type TTargetType = "local" | "internet-gateway" | "nat-gateway" | "endpoint" | "other";
export type TRoute = { destination: string; target: string; targetType: TTargetType; state: string };
export type TRouteTable = { id: string; name: string | null; main: boolean; subnetIds: string[]; routes: TRoute[] };
export type TInternetGateway = { id: string; name: string | null };
export type TNatGateway = { id: string; name: string | null; state: string; subnetId: string; publicIp: string | null };
export type TEndpoint = { id: string; service: string; type: string; state: string; routeTableIds: string[]; subnetIds: string[] };

export type TDirection = "inbound" | "outbound";
export type TSecurityRule = {
  id: string;
  direction: TDirection;
  /** "tcp", "udp", "icmp", "-1" (all) or a protocol number. */
  protocol: string;
  fromPort: number | null;
  toPort: number | null;
  /** A CIDR, security group ID or prefix list ID. */
  peer: string;
  description: string | null;
};
export type TSecurityGroup = { id: string; name: string; description: string; isDefault: boolean; rules: TSecurityRule[] };

export type TNaclEntry = { direction: TDirection; ruleNumber: number; protocol: string; fromPort: number | null; toPort: number | null; cidr: string; action: string };
export type TNetworkAcl = { id: string; name: string | null; isDefault: boolean; subnetIds: string[]; entries: TNaclEntry[] };
export type TBlockerKind = "interface" | "load-balancer" | "database" | "mount-target" | "transit-gateway" | "cache" | "serverless-cache";
/** Something this page doesn't manage that still uses the VPC. Databases, for example, have no network interface in the emulator. */
/** `cache`: the cache behind a network interface, or a serverless one. */
export type TBlocker = { id: string; kind: TBlockerKind; description: string; loadBalancerArn: string | null; cache: { id: string; kind: TVpcCache["kind"] } | null };
export type TVpcLoadBalancer = { arn: string; name: string; type: string; scheme: string; state: string; subnetIds: string[] };
/** `subnetIds`: those of its subnet group. It can be in any of them. */
export type TVpcDatabase = { id: string; cluster: boolean; engine: string; status: string; subnetIds: string[] };
/** `subnetIds`: those it may live in. */
export type TVpcCache = { id: string; kind: "group" | "cluster" | "serverless"; engine: string; status: string; subnetIds: string[] };
export type TVpcInstance = { id: string; name: string | null; state: string; subnetId: string | null };

export type TTopology = {
  vpc: { id: string; name: string | null; cidrs: string[]; isDefault: boolean; state: string; dnsSupport: boolean; dnsHostnames: boolean; tags: { key: string; value: string }[] };
  subnets: TSubnet[];
  routeTables: TRouteTable[];
  internetGateways: TInternetGateway[];
  natGateways: TNatGateway[];
  endpoints: TEndpoint[];
  securityGroups: TSecurityGroup[];
  networkAcls: TNetworkAcl[];
  /** Not terminated. They block deleting the VPC. */
  instances: TVpcInstance[];
  loadBalancers: TVpcLoadBalancer[];
  databases: TVpcDatabase[];
  caches: TVpcCache[];
  /** They also block deleting the VPC. */
  blockers: TBlocker[];
};

export type TDeleted = { kind: string; id: string };
/** One step of deleting a VPC: call again until `done`. */
export type TDeleteStep = { deleted: TDeleted[]; done: boolean };
export type TZone = { name: string; id: string };
