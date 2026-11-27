import { receiveSchema } from "@/features/sqs/schemas/sqs-schemas";
import { readJson, route } from "@/server/http/handler";
import { receiveMessages } from "@/server/sqs/messages";
import { queueParamSchema } from "@/server/sqs/params";

/** Not read-only: received messages are hidden for the visibility timeout and their receive count goes up. */
export const POST = route<{ name: string }>(async (request, params) => {
  const { name } = queueParamSchema.parse(params);
  return Response.json(await receiveMessages(name, receiveSchema.parse((await readJson(request)) ?? {})));
});
