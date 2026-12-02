export const lambdaKeys = {
  all: ["lambda"] as const,
  functions: () => [...lambdaKeys.all, "functions"] as const,
  function: (name: string) => [...lambdaKeys.all, "function", name] as const,
  log: (name: string) => [...lambdaKeys.all, "log", name] as const,
  sources: (arn: string) => [...lambdaKeys.all, "sources", arn] as const,
};
