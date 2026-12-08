import { setupSchema } from "@/features/config/schemas/config-schemas";
import { putSetup } from "@/server/config/writes";
import { readJson, route } from "@/server/http/handler";

export const PUT = route(async (request) => {
  await putSetup(setupSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
