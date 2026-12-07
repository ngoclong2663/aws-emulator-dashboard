export type TTag = { key: string; value: string };

export type TZone = {
  /** Without "/hostedzone/". */
  id: string;
  /** With its trailing dot removed. */
  name: string;
  private: boolean;
  recordCount: number;
  comment: string;
};

export type TPolicy = "simple" | "weighted" | "failover" | "latency" | "geolocation" | "geoproximity" | "multivalue" | "ip";

export type TAlias = { dnsName: string; zoneId: string; evaluateHealth: boolean };

/** What an alias points at, when the console knows it. */
export type TAliasTarget = { kind: "distribution" | "load-balancer" | "record"; label: string; dnsName: string; zoneId: string; href: string };

export type TRecord = {
  /** With its trailing dot removed, lowercase. */
  name: string;
  type: string;
  ttl: number | null;
  values: string[];
  alias: TAlias | null;
  /** The alias's target, matched by DNS name. */
  target: TAliasTarget | null;
  setId: string | null;
  policy: TPolicy;
  weight: number | null;
  region: string | null;
  failover: "PRIMARY" | "SECONDARY" | null;
  /** Geolocation: a country ("DE"), a US state ("US-CA"), a continent ("continent EU") or the default ("*"). */
  location: string | null;
  healthCheckId: string | null;
};

export type TZoneDetails = TZone & {
  nameServers: string[];
  vpcs: { region: string; id: string }[];
  records: TRecord[];
  /** What a new alias record can point at: distributions, load balancers and this zone's records. */
  aliasTargets: TAliasTarget[];
  tags: TTag[];
};

export type THealthStatus = "healthy" | "unhealthy" | "unknown";

export type THealthCheck = {
  id: string;
  name: string;
  type: string;
  /** "HTTPS 127.0.0.1:443/index.html", "TCP example.com:25", "2 of 3 children", "alarm cpu-high". */
  target: string;
  status: THealthStatus;
  /** One checker's last report, such as "Success: HTTP Status Code 200, OK". */
  report: string | null;
  checkers: number;
  healthyCheckers: number;
  inverted: boolean;
  disabled: boolean;
};

export type TObservation = { region: string; ip: string; status: string; checkedAt: string | null };

export type THealthCheckUser = { zoneId: string; zoneName: string; name: string; type: string; setId: string | null };

export type THealthCheckDetails = THealthCheck & {
  interval: number | null;
  failureThreshold: number | null;
  children: string[];
  healthThreshold: number | null;
  observations: TObservation[];
  /** The latest `HealthCheckStatus` of the last hour: 1 healthy, 0 not. */
  metric: number | null;
  usedBy: THealthCheckUser[];
  tags: TTag[];
};

export type TAnswerRecord = {
  setId: string | null;
  values: string[];
  /** Weighted: the share of answers, 0 to 1. */
  share: number | null;
  healthy: boolean | null;
  healthCheckId: string | null;
  chosen: boolean;
  note: string | null;
};

export type TTestResult = {
  name: string;
  type: string;
  emulator: { code: string; values: string[]; nameServer: string | null };
  /** Worked out from AWS's documented rules: the emulator doesn't apply failover, latency or geolocation. */
  aws: { code: string; values: string[]; policy: TPolicy | "cname" | "none"; reason: string; records: TAnswerRecord[] };
};
