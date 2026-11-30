import { labelVersionSchema, parameterQuerySchema } from "@/features/ssm/schemas/ssm-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { labelVersion } from "@/server/ssm/parameters";

export const POST = route(async (request) => {
  const { name } = parameterQuerySchema.parse(queryOf(request));
  return Response.json(await labelVersion(name, labelVersionSchema.parse(await readJson(request))));
});
