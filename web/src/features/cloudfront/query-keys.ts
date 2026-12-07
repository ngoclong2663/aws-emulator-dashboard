export const cloudfrontKeys = {
  all: ["cloudfront"] as const,
  distributions: () => [...cloudfrontKeys.all, "distributions"] as const,
  distribution: (id: string) => [...cloudfrontKeys.all, "distribution", id] as const,
};
