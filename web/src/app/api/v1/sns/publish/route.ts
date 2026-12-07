import { publishSchema } from "@/features/sns/schemas/sns-schemas";
import { readJson, route } from "@/server/http/handler";
import { publish } from "@/server/sns/topics";

export const POST = route(async (request) => Response.json(await publish(publishSchema.parse(await readJson(request)))));
