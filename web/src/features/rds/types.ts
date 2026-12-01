/** Shapes returned by `/api/v1/rds/...`. Mirrors the contract in pdm/epic10_rds. */

export type TPair = { key: string; value: string };

export type TInstance = {
  id: string;
  engine: string;
  engineVersion: string;
  status: string;
  instanceClass: string;
  /** Null: not part of a cluster. */
  clusterId: string | null;
  /** Without a subnet group: the default VPC. A fresh emulator names one that doesn't exist (measured). */
  vpcId: string | null;
  availabilityZone: string | null;
  multiAz: boolean;
  /** Inside the emulator's container. */
  port: number | null;
  /** GiB. */
  storage: number;
  createdAt: string | null;
};

export type TCluster = {
  id: string;
  engine: string;
  engineVersion: string;
  status: string;
  vpcId: string | null;
  port: number | null;
  members: { id: string; writer: boolean }[];
  createdAt: string | null;
};

type TNetwork = { subnetGroup: string | null; subnetIds: string[]; securityGroupIds: string[] };
export type TEvent = { at: string | null; message: string };
export type TLogFile = { name: string; size: number; writtenAt: string | null };

export type TInstanceDetails = TInstance &
  TNetwork & {
    arn: string;
    databaseName: string | null;
    username: string;
    /** The managed password's secret in Secrets Manager. */
    secretArn: string | null;
    storageType: string;
    encrypted: boolean;
    publiclyAccessible: boolean;
    deletionProtection: boolean;
    backupDays: number;
    backupWindow: string;
    maintenanceWindow: string;
    parameterGroups: { name: string; status: string }[];
    /** What changes in the next maintenance window. */
    pending: TPair[];
    replicaOf: string | null;
    replicas: string[];
    tags: TPair[];
    events: TEvent[];
    logs: TLogFile[];
  };

export type TClusterDetails = TCluster &
  TNetwork & {
    arn: string;
    databaseName: string | null;
    username: string;
    secretArn: string | null;
    encrypted: boolean;
    deletionProtection: boolean;
    /** The Data API. */
    httpEndpoint: boolean;
    backupDays: number;
    parameterGroup: string | null;
    tags: TPair[];
    events: TEvent[];
  };

export type TSnapshot = {
  id: string;
  kind: "instance" | "cluster";
  /** The database it is a copy of, which may be gone. */
  sourceId: string;
  type: string;
  status: string;
  engine: string;
  engineVersion: string;
  storage: number;
  encrypted: boolean;
  createdAt: string | null;
};

export type TSubnetGroup = { name: string; description: string; status: string; vpcId: string | null; subnets: { id: string; zone: string }[] };
export type TParameterGroup = { name: string; family: string; description: string };
export type TParameter = { name: string; value: string | null; source: string; applyType: string; modifiable: boolean; description: string | null };

/** What can be ordered: versions newest first, and the classes of one version. */
export type TOptions = { versions: string[]; defaultVersion: string; version: string; classes: string[] };
