import { tableQuerySchema } from "@/features/glue/schemas/glue-schemas";
import { deleteTable } from "@/server/glue/catalog";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const DELETE = route(async (request) => {
  const q = tableQuerySchema.parse(queryOf(request));
  await deleteTable(q.database, q.name);
  return new Response(null, { status: 204 });
});
