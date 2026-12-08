export type TApiKind = "http" | "rest" | "websocket";

export type TApiSummary = {
  id: string;
  name: string;
  kind: TApiKind;
  description: string | null;
  /** Where the console can reach it: the emulator's main port. Null for WebSocket APIs. */
  url: string | null;
  /** The endpoint AWS reports: on a port of its own that isn't published. */
  awsEndpoint: string | null;
  created: string | null;
  tags: Record<string, string>;
};

/** A Lambda function an API calls, and whether its policy lets API Gateway do it. */
export type TFunctionAccess = {
  name: string;
  arn: string;
  exists: boolean;
  /** The policy statement that allows it, or null. */
  allowedBy: string | null;
  /** The source ARN API Gateway calls with, for "Allow API Gateway to call this function". */
  sourceArn: string;
};

export type TThrottle = { rate: number; burst: number };

export type TCors = {
  allowOrigins: string[];
  allowMethods: string[];
  allowHeaders: string[];
  exposeHeaders: string[];
  maxAge: number | null;
  allowCredentials: boolean;
};

export type THttpRoute = {
  id: string;
  key: string;
  integrationId: string | null;
  authorizationType: string;
  authorizerId: string | null;
  scopes: string[];
};

export type THttpIntegration = {
  id: string;
  type: string;
  uri: string | null;
  method: string | null;
  payloadVersion: string | null;
  timeoutMs: number | null;
  /** The function's name for a Lambda integration. */
  functionName: string | null;
  routes: string[];
};

export type THttpAuthorizer = {
  id: string;
  name: string;
  type: string;
  identitySource: string[];
  issuer: string | null;
  audience: string[];
  functionName: string | null;
  simpleResponses: boolean;
  payloadVersion: string | null;
  ttl: number | null;
  routes: string[];
};

export type THttpStage = {
  name: string;
  url: string;
  autoDeploy: boolean;
  deploymentId: string | null;
  throttle: TThrottle | null;
  routeSettings: ({ routeKey: string } & TThrottle)[];
  accessLog: { arn: string; logGroup: string | null; format: string | null } | null;
  variables: Record<string, string>;
  updated: string | null;
};

export type TDeployment = { id: string; status: string | null; autoDeployed: boolean; created: string | null; description: string | null };

export type THttpApi = TApiSummary & {
  kind: "http";
  cors: TCors | null;
  routes: THttpRoute[];
  integrations: THttpIntegration[];
  authorizers: THttpAuthorizer[];
  stages: THttpStage[];
  deployments: TDeployment[];
  functions: TFunctionAccess[];
};

export type TRestIntegration = { type: string; uri: string | null; httpMethod: string | null; functionName: string | null };

export type TRestMethod = {
  method: string;
  authorizationType: string;
  authorizerId: string | null;
  apiKeyRequired: boolean;
  integration: TRestIntegration | null;
};

export type TRestResource = { id: string; path: string; parentId: string | null; methods: TRestMethod[] };

export type TRestAuthorizer = {
  id: string;
  name: string;
  type: string;
  identitySource: string | null;
  functionName: string | null;
  providerArns: string[];
  ttl: number | null;
};

export type TRestStage = {
  name: string;
  url: string;
  deploymentId: string | null;
  variables: Record<string, string>;
  /** Method settings by path ("*\/*" or "/orders/GET"). */
  methodSettings: ({ path: string } & TThrottle)[];
  created: string | null;
  updated: string | null;
  /** The methods the stage's deployment holds ("GET /orders"). */
  deployed: string[];
  /** Those of them that need an API key in the deployment, which may differ from the method's current setting. */
  keyRequired: string[];
};

export type TPlanRef = { id: string; name: string; stages: string[]; throttle: TThrottle | null; quota: TQuota | null; keys: TKeyRef[] };

export type TRestApi = TApiSummary & {
  kind: "rest";
  endpointType: string | null;
  apiKeySource: string | null;
  policy: string | null;
  resources: TRestResource[];
  authorizers: TRestAuthorizer[];
  stages: TRestStage[];
  deployments: TDeployment[];
  plans: TPlanRef[];
  functions: TFunctionAccess[];
};

export type TQuota = { limit: number; period: string; offset: number };
export type TKeyRef = { id: string; name: string; enabled: boolean };

export type TApiKey = { id: string; name: string; enabled: boolean; description: string | null; created: string | null; plans: { id: string; name: string }[] };

export type TUsagePlan = {
  id: string;
  name: string;
  description: string | null;
  throttle: TThrottle | null;
  quota: TQuota | null;
  stages: { apiId: string; apiName: string | null; stage: string }[];
  keys: TKeyRef[];
};

export type TUsage = { plan: string; start: string; end: string; keys: { id: string; name: string; days: { day: string; used: number; remaining: number }[] }[] };

export type TCheckResult = "pass" | "fail" | "info" | "skip";
export type TCheck = { step: string; result: TCheckResult; text: string };

export type TRequestResult = {
  url: string;
  status: number;
  headers: { name: string; value: string }[];
  body: string;
  truncated: boolean;
  ms: number;
  /** The route or method that answered, or null when none matched. */
  matched: string | null;
  checks: TCheck[];
  /** One sentence: why the status is what it is. */
  verdict: string;
  /** For a function error: the last lines of its log. */
  log: string[];
};
