import { trailQuerySchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { getTrail } from "@/server/cloudtrail/trails";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getTrail(trailQuerySchema.parse(queryOf(request)).name)));
