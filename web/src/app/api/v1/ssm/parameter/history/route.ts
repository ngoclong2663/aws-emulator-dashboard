import { parameterQuerySchema } from "@/features/ssm/schemas/ssm-schemas";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";
import { getHistory } from "@/server/ssm/parameters";

export const GET = route(async (request) =>
  Response.json({ versions: await getHistory(parameterQuerySchema.parse(queryOf(request)).name) }, NO_STORE),
);
