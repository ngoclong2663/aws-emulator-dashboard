import { trailQuerySchema, trailSchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { listTrails } from "@/server/cloudtrail/trails";
import { deleteTrail, putTrail } from "@/server/cloudtrail/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ trails: await listTrails() }));

export const PUT = route(async (request) => Response.json(await putTrail(trailSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteTrail(trailQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
