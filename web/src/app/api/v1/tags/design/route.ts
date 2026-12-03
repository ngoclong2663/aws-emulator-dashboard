import { taggedQuerySchema } from "@/features/tags/schemas/tags-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { tagDesign } from "@/server/tags/design";

export const GET = route(async (request) => {
  const { key, value } = taggedQuerySchema.parse(queryOf(request));
  return Response.json(await tagDesign(key, value));
});
