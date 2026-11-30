export const vpcKeys = {
  all: ["vpc"] as const,
  list: () => [...vpcKeys.all, "list"] as const,
  topology: (id: string) => [...vpcKeys.all, "topology", id] as const,
  zones: () => [...vpcKeys.all, "zones"] as const,
};
