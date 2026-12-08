export const athenaKeys = {
  all: ["athena"] as const,
  queries: (workgroup: string) => [...athenaKeys.all, "queries", workgroup] as const,
  query: (id: string, next: string) => [...athenaKeys.all, "query", id, next] as const,
  workgroups: () => [...athenaKeys.all, "workgroups"] as const,
  saved: () => [...athenaKeys.all, "saved"] as const,
};
