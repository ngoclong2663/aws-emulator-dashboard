import { taggedQuerySchema } from "@/features/tags/schemas/tags-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { tagCost } from "@/server/tags/cost";

export const GET = route(async (request) => {
  const { key, value } = taggedQuerySchema.parse(queryOf(request));
  return Response.json(await tagCost(key, value));
});
