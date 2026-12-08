import { resourceQuerySchema } from "@/features/config/schemas/config-schemas";
import { getResource } from "@/server/config/resources";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const q = resourceQuerySchema.parse(queryOf(request));
  return Response.json(await getResource(q.type, q.id));
});
