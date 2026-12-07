import { zoneQuerySchema } from "@/features/route53/schemas/route53-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getZone } from "@/server/route53/zones";

export const GET = route(async (request) => Response.json(await getZone(zoneQuerySchema.parse(queryOf(request)).id)));
