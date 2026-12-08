export const glueKeys = {
  all: ["glue"] as const,
  catalog: () => [...glueKeys.all, "catalog"] as const,
  table: (database: string, name: string) => [...glueKeys.all, "table", database, name] as const,
};
