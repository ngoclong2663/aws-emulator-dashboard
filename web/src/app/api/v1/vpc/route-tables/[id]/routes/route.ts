import { createRouteSchema, destinationQuerySchema, routeTableParamSchema } from "@/features/vpc/schemas/vpc-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { createRoute, deleteRoute } from "@/server/vpc/resources";

type TParams = { id: string };

export const POST = route<TParams>(async (request, params) => {
  const { id } = routeTableParamSchema.parse(params);
  await createRoute(id, createRouteSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

/** Destinations contain a slash, so they travel as ?destination=. */
export const DELETE = route<TParams>(async (request, params) => {
  const { id } = routeTableParamSchema.parse(params);
  await deleteRoute(id, destinationQuerySchema.parse(queryOf(request)).destination);
  return new Response(null, { status: 204 });
});
