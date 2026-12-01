import { databaseParamSchema, instanceActionSchema } from "@/features/rds/schemas/rds-schemas";
import { readJson, route } from "@/server/http/handler";
import { runAction } from "@/server/rds/instance-writes";

export const POST = route<{ id: string }>(async (request, params) => {
  const { id } = databaseParamSchema.parse(params);
  await runAction(id, instanceActionSchema.parse(await readJson(request)).action);
  return new Response(null, { status: 204 });
});
