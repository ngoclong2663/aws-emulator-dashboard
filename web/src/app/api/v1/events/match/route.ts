import { eventSchema } from "@/features/events/schemas/events-schemas";
import { matchEvent } from "@/server/events/rules";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json({ rules: await matchEvent(eventSchema.parse(await readJson(request))) }));
