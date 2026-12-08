import { eventsQuerySchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { listEvents } from "@/server/cloudtrail/events";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await listEvents(eventsQuerySchema.parse(queryOf(request)))));
