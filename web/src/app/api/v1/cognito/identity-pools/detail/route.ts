import { identityPoolQuerySchema } from "@/features/cognito/schemas/cognito-schemas";
import { getIdentityPool } from "@/server/cognito/identity";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getIdentityPool(identityPoolQuerySchema.parse(queryOf(request)).id)));
