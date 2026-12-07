export const snsKeys = {
  all: ["sns"] as const,
  topics: () => [...snsKeys.all, "topics"] as const,
  topic: (arn: string) => [...snsKeys.all, "topic", arn] as const,
};
