import { startSchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { readJson, route } from "@/server/http/handler";
import { startExecution } from "@/server/stepfunctions/executions";

export const POST = route(async (request) => Response.json(await startExecution(startSchema.parse(await readJson(request)))));
