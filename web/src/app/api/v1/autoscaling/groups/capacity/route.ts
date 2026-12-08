import { capacitySchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { setCapacity } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await setCapacity(capacitySchema.parse(await readJson(request)))));
