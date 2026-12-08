import { machineQuerySchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getMachine } from "@/server/stepfunctions/machines";

export const GET = route(async (request) => Response.json(await getMachine(machineQuerySchema.parse(queryOf(request)).arn)));
