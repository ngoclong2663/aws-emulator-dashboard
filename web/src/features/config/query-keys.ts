export const configKeys = {
  all: ["config"] as const,
  status: () => [...configKeys.all, "status"] as const,
  rules: () => [...configKeys.all, "rules"] as const,
  rule: (name: string) => [...configKeys.all, "rule", name] as const,
  resources: (type: string) => [...configKeys.all, "resources", type] as const,
  resource: (type: string, id: string) => [...configKeys.all, "resource", type, id] as const,
};
