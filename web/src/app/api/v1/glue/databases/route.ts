import { databaseQuerySchema, databaseSchema } from "@/features/glue/schemas/glue-schemas";
import { deleteDatabase, putDatabase } from "@/server/glue/catalog";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putDatabase(databaseSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteDatabase(databaseQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
