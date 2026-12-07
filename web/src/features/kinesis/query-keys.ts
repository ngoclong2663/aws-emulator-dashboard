export const kinesisKeys = {
  all: ["kinesis"] as const,
  streams: () => [...kinesisKeys.all, "streams"] as const,
  stream: (name: string) => [...kinesisKeys.all, "stream", name] as const,
};
