import { identityPoolQuerySchema, identityPoolSchema } from "@/features/cognito/schemas/cognito-schemas";
import { listIdentityPools } from "@/server/cognito/identity";
import { deleteIdentityPool, putIdentityPool } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json(await listIdentityPools()));

export const PUT = route(async (request) => Response.json(await putIdentityPool(identityPoolSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteIdentityPool(identityPoolQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
