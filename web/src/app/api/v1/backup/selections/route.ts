import { selectionQuerySchema, selectionSchema } from "@/features/backup/schemas/backup-schemas";
import { deleteSelection, putSelection } from "@/server/backup/plans";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const PUT = route(async (request) => Response.json(await putSelection(selectionSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  const q = selectionQuerySchema.parse(queryOf(request));
  await deleteSelection(q.planId, q.id);
  return new Response(null, { status: 204 });
});
