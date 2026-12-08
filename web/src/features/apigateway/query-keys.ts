export const apigatewayKeys = {
  all: ["apigateway"] as const,
  apis: () => [...apigatewayKeys.all, "apis"] as const,
  http: (id: string) => [...apigatewayKeys.all, "http", id] as const,
  rest: (id: string) => [...apigatewayKeys.all, "rest", id] as const,
  keys: () => [...apigatewayKeys.all, "keys"] as const,
  plans: () => [...apigatewayKeys.all, "plans"] as const,
  usage: (id: string) => [...apigatewayKeys.all, "usage", id] as const,
};
