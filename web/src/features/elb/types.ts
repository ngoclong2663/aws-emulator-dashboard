/** Shapes returned by `/api/v1/elb/...`. Mirrors the contract in pdm/epic9_elb. */

export type TPair = { key: string; value: string };

export type TLoadBalancer = {
  arn: string;
  name: string;
  /** "application", "network" or "gateway". */
  type: string;
  scheme: string;
  state: string;
  /** In the emulator: 127.0.0.1 and a port inside its container. */
  dnsName: string;
  vpcId: string;
  createdAt: string | null;
  zones: { name: string; subnetId: string }[];
  securityGroupIds: string[];
};

export type TCondition = {
  /** "path-pattern", "host-header", "http-header", "http-request-method", "query-string" or "source-ip". */
  field: string;
  /** The header's name, for http-header. */
  header: string | null;
  /** Any of them matches. Query strings read "key=value", or "value" for any key. */
  values: string[];
  /** The values are regular expressions. */
  regex: boolean;
};

export type TRedirect = { protocol: string; host: string; port: string; path: string; query: string; statusCode: string };
export type TAction = {
  type: string;
  targetGroups: { arn: string; weight: number }[];
  redirect: TRedirect | null;
  fixedResponse: { statusCode: string; contentType: string | null; body: string | null } | null;
};

export type TRule = {
  arn: string;
  /** Null: the default rule, tried last. */
  priority: number | null;
  conditions: TCondition[];
  actions: TAction[];
  /** "host-header-rewrite" or "url-rewrite": what changes before the action. */
  transforms: string[];
  /** False for the default rule (edited with its listener), and for what the form can't show completely. */
  editable: boolean;
};

/** Rules come in the order they are tried. */
export type TListener = { arn: string; protocol: string; port: number; sslPolicy: string | null; certificateArns: string[]; rules: TRule[] };

/** Listeners are sorted by port. */
export type TLoadBalancerDetails = TLoadBalancer & { deletionProtection: boolean; listeners: TListener[]; attributes: TPair[]; tags: TPair[] };

export type THealthCheck = {
  enabled: boolean;
  protocol: string;
  port: string;
  path: string | null;
  matcher: string | null;
  interval: number;
  timeout: number;
  healthyThreshold: number;
  unhealthyThreshold: number;
};

export type TTargetGroup = {
  arn: string;
  name: string;
  /** "instance", "ip", "lambda" or "alb". */
  targetType: string;
  protocol: string | null;
  port: number | null;
  vpcId: string | null;
  loadBalancerArns: string[];
  healthCheck: THealthCheck;
};

export type TTarget = { id: string; port: number | null; availabilityZone: string | null; state: string; reason: string | null; description: string | null };
/** A rule that forwards to the group. `priority` null: the listener's default rule. */
export type TUse = { loadBalancerArn: string; listenerArn: string; protocol: string; port: number; priority: number | null; weight: number };

export type TTargetGroupDetails = TTargetGroup & { targets: TTarget[]; usedBy: TUse[]; attributes: TPair[]; tags: TPair[] };
