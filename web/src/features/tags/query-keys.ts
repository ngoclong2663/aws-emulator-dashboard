export const tagKeys = {
  all: ["tags"] as const,
  list: () => [...tagKeys.all, "list"] as const,
  resources: (key: string, value: string | null) => [...tagKeys.all, "resources", key, value] as const,
  diagram: (key: string, value: string | null) => [...tagKeys.all, "diagram", key, value] as const,
  cost: (key: string, value: string | null) => [...tagKeys.all, "cost", key, value] as const,
};
