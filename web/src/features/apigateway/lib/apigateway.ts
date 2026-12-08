import type { TApiKind } from "../types";

export const APIS_HREF = "/apigateway";
export const KEYS_HREF = "/apigateway/api-keys";
export const PLANS_HREF = "/apigateway/usage-plans";

export const apiHref = (kind: TApiKind, id: string) => (kind === "rest" ? `/apigateway/rest?id=${encodeURIComponent(id)}` : `/apigateway/http?id=${encodeURIComponent(id)}`);
export { functionHref } from "@/features/lambda/components/parts";
export { logGroupHref } from "@/features/cloudwatch/lib/cloudwatch";

export const KIND_LABELS: Record<TApiKind, string> = { http: "HTTP", rest: "REST", websocket: "WebSocket" };

export const INTEGRATION_LABELS: Record<string, string> = {
  AWS_PROXY: "Lambda proxy",
  AWS: "Lambda",
  HTTP_PROXY: "HTTP proxy",
  HTTP: "HTTP",
  MOCK: "Mock",
};

export const AUTH_LABELS: Record<string, string> = {
  NONE: "None",
  JWT: "JWT",
  CUSTOM: "Lambda authorizer",
  AWS_IAM: "IAM (SigV4)",
  COGNITO_USER_POOLS: "Cognito user pool",
};

export const throttleText = (t: { rate: number; burst: number } | null, fallback = "Account default (10,000 a second, burst 5,000)") =>
  t ? `${t.rate.toLocaleString("en-US")} a second, burst ${t.burst.toLocaleString("en-US")}` : fallback;
