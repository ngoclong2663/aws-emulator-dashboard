import { createQueueSchema } from "@/features/sqs/schemas/sqs-schemas";
import { readJson, route } from "@/server/http/handler";
import { createQueue, listQueues } from "@/server/sqs/queues";

export const GET = route(async () => Response.json({ queues: await listQueues() }));

export const POST = route(async (request) => {
  const body = createQueueSchema.parse(await readJson(request));
  return Response.json(await createQueue(body), { status: 201 });
});
