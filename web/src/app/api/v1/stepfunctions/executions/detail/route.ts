import { executionQuerySchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getExecution } from "@/server/stepfunctions/executions";

export const GET = route(async (request) => Response.json(await getExecution(executionQuerySchema.parse(queryOf(request)).arn)));
