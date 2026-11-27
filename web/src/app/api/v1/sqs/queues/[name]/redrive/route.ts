import { route } from "@/server/http/handler";
import { queueParamSchema } from "@/server/sqs/params";
import { redriveStatus, startRedrive } from "@/server/sqs/queues";

type TParams = { name: string };

/** This queue is a dead-letter queue: move its messages back to their source queues. */
export const POST = route<TParams>(async (_request, params) =>
  Response.json(await startRedrive(queueParamSchema.parse(params).name), { status: 202 }),
);

export const GET = route<TParams>(async (_request, params) => Response.json(await redriveStatus(queueParamSchema.parse(params).name)));
