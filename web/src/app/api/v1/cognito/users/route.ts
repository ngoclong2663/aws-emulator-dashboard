import { userDeleteSchema, userSchema, usersQuerySchema } from "@/features/cognito/schemas/cognito-schemas";
import { listUsers } from "@/server/cognito/pools";
import { deleteUser, putUser } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const q = usersQuerySchema.parse(queryOf(request));
  return Response.json(await listUsers(q.poolId, q.filter));
});

export const PUT = route(async (request) => Response.json(await putUser(userSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = userDeleteSchema.parse(queryOf(request));
  await deleteUser(q.poolId, q.username);
  return new Response(null, { status: 204 });
});
