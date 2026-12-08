import { queryQuerySchema } from "@/features/athena/schemas/athena-schemas";
import { getQuery } from "@/server/athena/queries";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const q = queryQuerySchema.parse(queryOf(request));
  return Response.json(await getQuery(q.id, q.next));
});
