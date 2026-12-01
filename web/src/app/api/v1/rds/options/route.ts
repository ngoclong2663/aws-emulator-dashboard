import { optionsQuerySchema } from "@/features/rds/schemas/rds-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listOptions } from "@/server/rds/options";

export const GET = route(async (request) => {
  const { engine, version } = optionsQuerySchema.parse(queryOf(request));
  return Response.json(await listOptions(engine, version));
});
