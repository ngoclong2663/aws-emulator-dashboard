import { stopSchema } from "@/features/athena/schemas/athena-schemas";
import { stopQuery } from "@/server/athena/queries";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  await stopQuery(stopSchema.parse(await readJson(request)).id);
  return new Response(null, { status: 204 });
});
