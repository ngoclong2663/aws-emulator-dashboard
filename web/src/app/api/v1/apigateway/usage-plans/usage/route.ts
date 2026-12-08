import { planQuerySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { planUsage } from "@/server/apigateway/keys";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await planUsage(planQuerySchema.parse(queryOf(request)).id)));
