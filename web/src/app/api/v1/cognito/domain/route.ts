import { domainDeleteSchema, domainSchema } from "@/features/cognito/schemas/cognito-schemas";
import { deleteDomain, putDomain } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putDomain(domainSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = domainDeleteSchema.parse(queryOf(request));
  await deleteDomain(q.poolId, q.domain);
  return new Response(null, { status: 204 });
});
