import { route } from "@/server/http/handler";
import { queueParamSchema } from "@/server/sqs/params";
import { deleteQueue, getQueue } from "@/server/sqs/queues";

type TParams = { name: string };

export const GET = route<TParams>(async (_request, params) => Response.json(await getQueue(queueParamSchema.parse(params).name)));

export const DELETE = route<TParams>(async (_request, params) => {
  await deleteQueue(queueParamSchema.parse(params).name);
  return new Response(null, { status: 204 });
});
