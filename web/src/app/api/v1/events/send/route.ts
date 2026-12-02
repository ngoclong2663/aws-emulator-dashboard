import { eventSchema } from "@/features/events/schemas/events-schemas";
import { sendEvent } from "@/server/events/rules";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await sendEvent(eventSchema.parse(await readJson(request)))));
