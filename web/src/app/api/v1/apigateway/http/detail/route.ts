import { apiQuerySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { getHttpApi } from "@/server/apigateway/apis";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getHttpApi(apiQuerySchema.parse(queryOf(request)).id)));
