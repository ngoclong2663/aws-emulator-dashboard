import { savedQuerySchema, savedSchema } from "@/features/athena/schemas/athena-schemas";
import { deleteSaved, listSaved, putSaved } from "@/server/athena/saved";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ queries: await listSaved() }));

export const PUT = route(async (request) => Response.json(await putSaved(savedSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteSaved(savedQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
