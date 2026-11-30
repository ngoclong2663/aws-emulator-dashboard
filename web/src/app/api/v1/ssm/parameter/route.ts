import { parameterQuerySchema, updateParameterSchema } from "@/features/ssm/schemas/ssm-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { deleteParameter, getParameter, updateParameter } from "@/server/ssm/parameters";

/** Names contain slashes, so they travel as ?name=. */
export const GET = route(async (request) => Response.json(await getParameter(parameterQuerySchema.parse(queryOf(request)).name)));

export const PUT = route(async (request) => {
  const { name } = parameterQuerySchema.parse(queryOf(request));
  return Response.json(await updateParameter(name, updateParameterSchema.parse(await readJson(request))));
});

export const DELETE = route(async (request) => {
  await deleteParameter(parameterQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
