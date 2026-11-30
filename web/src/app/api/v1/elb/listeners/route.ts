import { createListenerSchema, listenerArnSchema, updateListenerSchema } from "@/features/elb/schemas/elb-schemas";
import { createListener, deleteListener, updateListener } from "@/server/elb/listener-writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const POST = route(async (request) => Response.json(await createListener(createListenerSchema.parse(await readJson(request))), { status: 201 }));

/** Its port and default action. The other rules stay. */
export const PUT = route(async (request) => {
  const { arn } = listenerArnSchema.parse(queryOf(request));
  await updateListener(arn, updateListenerSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route(async (request) => {
  await deleteListener(listenerArnSchema.parse(queryOf(request)).arn);
  return new Response(null, { status: 204 });
});
