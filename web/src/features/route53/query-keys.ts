export const route53Keys = {
  all: ["route53"] as const,
  zones: () => [...route53Keys.all, "zones"] as const,
  zone: (id: string) => [...route53Keys.all, "zone", id] as const,
  healthChecks: () => [...route53Keys.all, "health-checks"] as const,
  healthCheck: (id: string) => [...route53Keys.all, "health-check", id] as const,
};
