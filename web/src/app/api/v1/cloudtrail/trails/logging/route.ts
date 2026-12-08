import { loggingSchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { setLogging } from "@/server/cloudtrail/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  await setLogging(loggingSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
