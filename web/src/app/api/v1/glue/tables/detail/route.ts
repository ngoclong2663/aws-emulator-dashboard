import { tableQuerySchema } from "@/features/glue/schemas/glue-schemas";
import { getTable } from "@/server/glue/catalog";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const q = tableQuerySchema.parse(queryOf(request));
  return Response.json(await getTable(q.database, q.name));
});
