import { taggedQuerySchema } from "@/features/tags/schemas/tags-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { tagDiagram } from "@/server/tags/diagram";

export const GET = route(async (request) => {
  const { key, value } = taggedQuerySchema.parse(queryOf(request));
  return Response.json(await tagDiagram(key, value));
});
