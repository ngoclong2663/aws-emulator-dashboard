import { databaseParamSchema, deleteInstanceQuerySchema, modifyInstanceSchema } from "@/features/rds/schemas/rds-schemas";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { deleteInstance, modifyInstance } from "@/server/rds/instance-writes";
import { getInstance } from "@/server/rds/instances";

export const GET = route<{ id: string }>(async (_request, params) => Response.json(await getInstance(databaseParamSchema.parse(params).id)));

export const PATCH = route<{ id: string }>(async (request, params) => {
  const { id } = databaseParamSchema.parse(params);
  await modifyInstance(id, modifyInstanceSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});

export const DELETE = route<{ id: string }>(async (request, params) => {
  const { id } = databaseParamSchema.parse(params);
  await deleteInstance(id, deleteInstanceQuerySchema.parse(queryOf(request)).finalSnapshot);
  return new Response(null, { status: 204 });
});
