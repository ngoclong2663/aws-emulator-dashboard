export const secretKeys = {
  all: ["secrets"] as const,
  lists: () => [...secretKeys.all, "list"] as const,
  list: (includeDeleted: boolean) => [...secretKeys.lists(), includeDeleted] as const,
  secret: (id: string) => [...secretKeys.all, "secret", id] as const,
  versions: (id: string) => [...secretKeys.secret(id), "versions"] as const,
};
