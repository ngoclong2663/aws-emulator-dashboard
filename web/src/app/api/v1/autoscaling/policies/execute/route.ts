import { executePolicySchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { executePolicy } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await executePolicy(executePolicySchema.parse(await readJson(request)))));
