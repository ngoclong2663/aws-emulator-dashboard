import { deleteMessagesSchema, sendMessageSchema } from "@/features/sqs/schemas/sqs-schemas";
import { readJson, route } from "@/server/http/handler";
import { deleteMessages, sendMessage } from "@/server/sqs/messages";
import { queueParamSchema } from "@/server/sqs/params";

type TParams = { name: string };

export const POST = route<TParams>(async (request, params) => {
  const { name } = queueParamSchema.parse(params);
  return Response.json(await sendMessage(name, sendMessageSchema.parse(await readJson(request))), { status: 201 });
});

export const DELETE = route<TParams>(async (request, params) => {
  const { name } = queueParamSchema.parse(params);
  const { receiptHandles } = deleteMessagesSchema.parse(await readJson(request));
  return Response.json(await deleteMessages(name, receiptHandles));
});
