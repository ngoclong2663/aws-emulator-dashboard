export const ssmKeys = {
  all: ["ssm"] as const,
  list: () => [...ssmKeys.all, "list"] as const,
  parameter: (name: string) => [...ssmKeys.all, "parameter", name] as const,
  value: (name: string) => [...ssmKeys.parameter(name), "value"] as const,
  history: (name: string) => [...ssmKeys.parameter(name), "history"] as const,
};
