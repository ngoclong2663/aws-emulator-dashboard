import { keyQuerySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { keyValue } from "@/server/apigateway/keys";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await keyValue(keyQuerySchema.parse(queryOf(request)).id)));
