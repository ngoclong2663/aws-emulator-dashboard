export const sqsKeys = {
  all: ["sqs"] as const,
  queues: () => [...sqsKeys.all, "queues"] as const,
  queue: (name: string) => [...sqsKeys.all, "queue", name] as const,
  redrive: (name: string) => [...sqsKeys.queue(name), "redrive"] as const,
};
