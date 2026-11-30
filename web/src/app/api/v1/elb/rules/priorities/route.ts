import { listenerQuerySchema, orderSchema } from "@/features/elb/schemas/rule-schemas";
import { setOrder } from "@/server/elb/rule-writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => {
  const { listener } = listenerQuerySchema.parse(queryOf(request));
  await setOrder(listener, orderSchema.parse(await readJson(request)).order);
  return new Response(null, { status: 204 });
});
