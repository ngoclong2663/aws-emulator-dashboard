export const s3Keys = {
  all: ["s3"] as const,
  buckets: () => [...s3Keys.all, "buckets"] as const,
  bucket: (bucket: string) => [...s3Keys.all, "bucket", bucket] as const,
  objects: (bucket: string, prefix: string, search: string) =>
    [...s3Keys.bucket(bucket), "objects", { prefix, search }] as const,
  objectDetails: (bucket: string, key: string) => [...s3Keys.bucket(bucket), "details", key] as const,
  objectPreview: (bucket: string, key: string) => [...s3Keys.bucket(bucket), "preview", key] as const,
};
