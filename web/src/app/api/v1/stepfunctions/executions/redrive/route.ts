import { redriveSchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { readJson, route } from "@/server/http/handler";
import { redriveExecution } from "@/server/stepfunctions/executions";

export const POST = route(async (request) => {
  await redriveExecution(redriveSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
