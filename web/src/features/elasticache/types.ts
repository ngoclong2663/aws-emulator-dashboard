/** Shapes returned by `/api/v1/elasticache/...`. Mirrors the contract in pdm/epic11_elasticache. */

export type TPair = { key: string; value: string };
/** A replication group, a cluster of its own, or a serverless cache. */
export type TCacheKind = "group" | "cluster" | "serverless";

export type TCache = {
  id: string;
  kind: TCacheKind;
  engine: string;
  engineVersion: string;
  status: string;
  /** Null: serverless. */
  nodeType: string | null;
  shardCount: number;
  nodeCount: number;
  clusterMode: boolean;
  /** Without a subnet group the emulator names none. */
  vpcId: string | null;
  createdAt: string | null;
};

/** Inside the emulator's container. Not served: the emulator gives it an AWS-like name that nothing answers. */
export type TEndpoint = { address: string; port: number; served: boolean };
/** `role`: "primary" or "replica". AWS names none with cluster mode. */
export type TNode = { id: string; role: string | null; zone: string | null; status: string; endpoint: TEndpoint | null };
export type TShard = { id: string; slots: string | null; status: string; nodes: TNode[] };
export type TEvent = { at: string | null; message: string };

export type TCacheDetails = TCache & {
  description: string | null;
  arn: string;
  /** A cluster that is a node of this replication group. */
  groupId: string | null;
  subnetGroup: string | null;
  subnetIds: string[];
  securityGroupIds: string[];
  /** Whether its security groups let a client in on 6379. Null: nothing answers anyway. Another port may have been asked for, which AWS Emulator doesn't return. */
  access: boolean | null;
  primary: TEndpoint | null;
  reader: TEndpoint | null;
  /** Cluster mode and Memcached. */
  configuration: TEndpoint | null;
  shards: TShard[];
  tls: boolean;
  /** "users": by the users of its user groups. */
  auth: "none" | "token" | "users";
  userGroupIds: string[];
  encrypted: boolean;
  automaticFailover: boolean;
  multiAz: boolean;
  backupDays: number;
  backupWindow: string | null;
  maintenanceWindow: string | null;
  parameterGroup: { name: string; status: string } | null;
  pending: TPair[];
  tags: TPair[];
  events: TEvent[];
};

export type TSnapshot = {
  name: string;
  kind: TCacheKind;
  /** The cache it is a copy of, which may be gone. */
  sourceId: string;
  type: string;
  status: string;
  engine: string;
  engineVersion: string;
  nodeType: string | null;
  createdAt: string | null;
};

export type TSubnetGroup = { name: string; description: string; vpcId: string | null; subnets: { id: string; zone: string }[] };
export type TParameterGroup = { name: string; family: string; description: string };
export type TParameter = { name: string; value: string | null; source: string; changeType: string; modifiable: boolean; description: string | null };
/** `authentication`: "password", "no-password" or "iam". Never a password. */
export type TUser = { id: string; name: string; engine: string; status: string; access: string; authentication: string; passwordCount: number; groupIds: string[] };
export type TUserGroup = { id: string; engine: string; status: string; userIds: string[]; replicationGroupIds: string[]; serverlessCacheIds: string[] };
