import { subscriptionQuerySchema, subscriptionUpdateSchema } from "@/features/sns/schemas/sns-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { unsubscribe, updateSubscription } from "@/server/sns/topics";

export const PUT = route(async (request) => Response.json(await updateSubscription(subscriptionUpdateSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await unsubscribe(subscriptionQuerySchema.parse(queryOf(request)).arn);
  return new Response(null, { status: 204 });
});
