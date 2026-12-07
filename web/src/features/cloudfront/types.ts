import type { TAccess } from "@/features/events/types";

export type TTag = { key: string; value: string };

export type TDistribution = {
  id: string;
  arn: string;
  /** In the emulator 127.0.0.1:<port>, reachable only inside its container. */
  domain: string;
  status: string;
  enabled: boolean;
  comment: string;
  /** The Name tag, if any. */
  name: string;
  aliases: string[];
  origins: number;
  priceClass: string;
};

export type TOrigin = {
  id: string;
  domain: string;
  kind: "s3" | "custom";
  /** For an S3 origin. */
  bucket: string | null;
  path: string;
  oac: { id: string; name: string } | null;
  /** The legacy origin access identity, if one is set. */
  oai: string | null;
  /** Whether the bucket policy lets this distribution read; null for a custom origin or another account's bucket. */
  access: TAccess;
  /** The statement that lets this distribution read the bucket, when it can't. */
  statement: string | null;
};

export type TOriginGroup = { id: string; members: string[]; statusCodes: number[] };

export type TBehavior = {
  /** null for the default behaviour. */
  path: string | null;
  origin: string;
  viewerProtocol: string;
  /** A managed policy's name, or the policy's ID. */
  cachePolicy: string;
  methods: string[];
  functions: { event: string; name: string; arn: string }[];
  lambdas: { event: string; arn: string }[];
  /** Names of the key groups whose keys sign URLs for this behaviour. */
  keyGroups: string[];
};

export type TErrorResponse = { code: number; page: string | null; responseCode: string | null; ttl: number | null };

export type TInvalidation = { id: string; status: string; createdAt: string | null };

export type TGeo = { type: "none" | "whitelist" | "blacklist"; countries: string[] };

export type TDistributionMetrics = { requests: number | null; errorRate4xx: number | null; errorRate5xx: number | null };

export type TDistributionDetails = TDistribution & {
  defaultRoot: string;
  origins: number;
  originList: TOrigin[];
  groups: TOriginGroup[];
  behaviors: TBehavior[];
  errors: TErrorResponse[];
  geo: TGeo;
  invalidations: TInvalidation[];
  metrics: TDistributionMetrics;
  tags: TTag[];
};

export type TRequestResult = {
  url: string;
  status: number;
  statusText: string;
  /** X-Cache, Location, Content-Type, Age. */
  headers: Record<string, string>;
  /** The first 2 KB, as text. */
  body: string;
  bytes: number;
  /** The behaviour that matched the path: null is the default one. */
  behavior: string | null;
  origin: string;
  /** Why the result is what it is, worked out from the status, the body and the configuration. */
  explain: string[];
};

export type TFunctionTest = {
  /** What the function returned: a request passed on, or a response it made itself. */
  output: unknown;
  error: string | null;
  utilization: number | null;
  logs: string[];
};
