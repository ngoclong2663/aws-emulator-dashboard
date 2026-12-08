import { completeHookSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { completeHook } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await completeHook(completeHookSchema.parse(await readJson(request)))));
