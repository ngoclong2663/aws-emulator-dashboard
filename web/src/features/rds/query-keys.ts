export const rdsKeys = {
  all: ["rds"] as const,
  databases: () => [...rdsKeys.all, "databases"] as const,
  instance: (id: string) => [...rdsKeys.all, "instance", id] as const,
  log: (id: string, file: string) => [...rdsKeys.instance(id), "log", file] as const,
  cluster: (id: string) => [...rdsKeys.all, "cluster", id] as const,
  snapshots: () => [...rdsKeys.all, "snapshots"] as const,
  options: (engine: string, version: string) => [...rdsKeys.all, "options", engine, version] as const,
  subnetGroups: () => [...rdsKeys.all, "subnet-groups"] as const,
  parameterGroups: () => [...rdsKeys.all, "parameter-groups"] as const,
  parameters: (name: string) => [...rdsKeys.all, "parameters", name] as const,
};
