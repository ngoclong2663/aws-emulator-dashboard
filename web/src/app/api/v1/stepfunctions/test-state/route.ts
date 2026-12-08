import { testStateSchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { readJson, route } from "@/server/http/handler";
import { testState } from "@/server/stepfunctions/executions";

export const POST = route(async (request) => Response.json(await testState(testStateSchema.parse(await readJson(request)))));
