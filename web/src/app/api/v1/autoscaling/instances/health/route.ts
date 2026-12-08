import { healthSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { setHealth } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await setHealth(healthSchema.parse(await readJson(request)))));
