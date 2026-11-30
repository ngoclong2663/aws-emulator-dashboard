import { createParameterSchema, deleteParametersSchema, listParametersQuerySchema } from "@/features/ssm/schemas/ssm-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { createParameter, deleteParameters, listParameters } from "@/server/ssm/parameters";

export const GET = route(async (request) => {
  const { path, recursive } = listParametersQuerySchema.parse(queryOf(request));
  return Response.json({ parameters: await listParameters(path, recursive === "true") });
});

export const POST = route(async (request) => {
  const body = createParameterSchema.parse(await readJson(request));
  return Response.json(await createParameter(body), { status: 201 });
});

export const DELETE = route(async (request) => {
  const { names } = deleteParametersSchema.parse(await readJson(request));
  return Response.json(await deleteParameters(names));
});
