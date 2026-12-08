import { workgroupQuerySchema, workgroupSchema } from "@/features/athena/schemas/athena-schemas";
import { deleteWorkgroup, listWorkgroups, putWorkgroup } from "@/server/athena/workgroups";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ workgroups: await listWorkgroups() }));

export const PUT = route(async (request) => Response.json(await putWorkgroup(workgroupSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteWorkgroup(workgroupQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
