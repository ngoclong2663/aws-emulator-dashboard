import { eventQuerySchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { getEvent } from "@/server/cloudtrail/events";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getEvent(eventQuerySchema.parse(queryOf(request)).id)));
