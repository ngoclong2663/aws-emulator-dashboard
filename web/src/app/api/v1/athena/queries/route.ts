import { queriesQuerySchema, querySchema } from "@/features/athena/schemas/athena-schemas";
import { listQueries, startQuery } from "@/server/athena/queries";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const q = queriesQuerySchema.parse(queryOf(request));
  return Response.json(await listQueries(q.workgroup, q.next));
});

export const POST = route(async (request) => Response.json(await startQuery(querySchema.parse(await readJson(request)))));
