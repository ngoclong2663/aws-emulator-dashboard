import { httpStageSchema, stageQuerySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deleteHttpStage, putHttpStage } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putHttpStage(httpStageSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = stageQuerySchema.parse(queryOf(request));
  await deleteHttpStage(q.apiId, q.name);
  return new Response(null, { status: 204 });
});
