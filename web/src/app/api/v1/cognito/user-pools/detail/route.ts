import { poolQuerySchema } from "@/features/cognito/schemas/cognito-schemas";
import { getPool } from "@/server/cognito/pools";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getPool(poolQuerySchema.parse(queryOf(request)).id)));
