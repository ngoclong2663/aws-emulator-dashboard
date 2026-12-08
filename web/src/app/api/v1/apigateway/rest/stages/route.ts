import { restStageSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { putRestStage } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";

export const PUT = route(async (request) => Response.json(await putRestStage(restStageSchema.parse(await readJson(request)))));
