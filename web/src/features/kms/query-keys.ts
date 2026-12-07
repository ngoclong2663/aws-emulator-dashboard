export const kmsKeys = {
  all: ["kms"] as const,
  keys: () => [...kmsKeys.all, "keys"] as const,
  key: (id: string) => [...kmsKeys.all, "key", id] as const,
  users: (id: string) => [...kmsKeys.all, "users", id] as const,
};
