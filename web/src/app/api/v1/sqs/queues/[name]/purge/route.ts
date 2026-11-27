import { route } from "@/server/http/handler";
import { queueParamSchema } from "@/server/sqs/params";
import { purgeQueue } from "@/server/sqs/queues";

/** AWS (and the emulator) allow one purge per queue every 60 seconds. */
export const POST = route<{ name: string }>(async (_request, params) => {
  await purgeQueue(queueParamSchema.parse(params).name);
  return new Response(null, { status: 204 });
});
