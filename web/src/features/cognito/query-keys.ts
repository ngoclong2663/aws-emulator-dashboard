export const cognitoKeys = {
  all: ["cognito"] as const,
  pools: () => [...cognitoKeys.all, "pools"] as const,
  pool: (id: string) => [...cognitoKeys.all, "pool", id] as const,
  users: (poolId: string, filter: string) => [...cognitoKeys.all, "users", poolId, filter] as const,
  identityPools: () => [...cognitoKeys.all, "identity-pools"] as const,
  identityPool: (id: string) => [...cognitoKeys.all, "identity-pool", id] as const,
};
