import { databaseParamSchema, logQuerySchema } from "@/features/rds/schemas/rds-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getLog } from "@/server/rds/instances";

/** File names have slashes, so they travel as ?file=. */
export const GET = route<{ id: string }>(async (request, params) => {
  const { id } = databaseParamSchema.parse(params);
  return Response.json(await getLog(id, logQuerySchema.parse(queryOf(request)).file));
});
