import { processesSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { setProcesses } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await setProcesses(processesSchema.parse(await readJson(request)))));
