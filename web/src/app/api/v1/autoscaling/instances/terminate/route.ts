import { terminateSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { terminateInstance } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await terminateInstance(terminateSchema.parse(await readJson(request)))));
