import { taggedQuerySchema } from "@/features/tags/schemas/tags-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listTaggedResources } from "@/server/tags/resources";

export const GET = route(async (request) => {
  const { key, value } = taggedQuerySchema.parse(queryOf(request));
  return Response.json({ resources: await listTaggedResources(key, value) });
});
