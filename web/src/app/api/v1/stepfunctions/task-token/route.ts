import { tokenSchema } from "@/features/stepfunctions/schemas/stepfunctions-schemas";
import { readJson, route } from "@/server/http/handler";
import { sendToken } from "@/server/stepfunctions/executions";

export const POST = route(async (request) => {
  await sendToken(tokenSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
