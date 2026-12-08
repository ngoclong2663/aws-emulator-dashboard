import { standbySchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { standby } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await standby(standbySchema.parse(await readJson(request)))));
