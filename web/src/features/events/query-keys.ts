export const eventKeys = {
  all: ["events"] as const,
  buses: () => [...eventKeys.all, "buses"] as const,
  rules: () => [...eventKeys.all, "rules"] as const,
  rule: (bus: string, name: string) => [...eventKeys.all, "rule", bus, name] as const,
  archives: () => [...eventKeys.all, "archives"] as const,
  schedules: () => [...eventKeys.all, "schedules"] as const,
  schedule: (group: string, name: string) => [...eventKeys.all, "schedule", group, name] as const,
};
