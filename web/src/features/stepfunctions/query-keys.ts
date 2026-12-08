export const stepfunctionsKeys = {
  all: ["stepfunctions"] as const,
  machines: () => [...stepfunctionsKeys.all, "machines"] as const,
  machine: (arn: string) => [...stepfunctionsKeys.all, "machine", arn] as const,
  execution: (arn: string) => [...stepfunctionsKeys.all, "execution", arn] as const,
};
