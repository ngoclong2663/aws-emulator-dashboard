import { valueQuerySchema } from "@/features/ssm/schemas/ssm-schemas";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { getParameterValue } from "@/server/ssm/parameters";

export const GET = route(async (request) => {
  const { name, selector, decrypt } = valueQuerySchema.parse(queryOf(request));
  return Response.json(await getParameterValue(name, selector, decrypt === "true"), NO_STORE);
});
