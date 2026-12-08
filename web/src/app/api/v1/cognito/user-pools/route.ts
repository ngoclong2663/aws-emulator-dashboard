import { poolQuerySchema, userPoolSchema } from "@/features/cognito/schemas/cognito-schemas";
import { listPools } from "@/server/cognito/pools";
import { deleteUserPool, putUserPool } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json(await listPools()));

export const PUT = route(async (request) => Response.json(await putUserPool(userPoolSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteUserPool(poolQuerySchema.parse(queryOf(request)).id);
  return new Response(null, { status: 204 });
});
