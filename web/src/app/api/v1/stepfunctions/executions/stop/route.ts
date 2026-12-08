import { stopSchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { readJson, route } from "@/server/http/handler";
import { stopExecution } from "@/server/stepfunctions/executions";

export const POST = route(async (request) => {
  await stopExecution(stopSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
