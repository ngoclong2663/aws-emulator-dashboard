export const tagKeys = {
  all: ["tags"] as const,
  list: () => [...tagKeys.all, "list"] as const,
  resources: (key: string, value: string | null) => [...tagKeys.all, "resources", key, value] as const,
};
