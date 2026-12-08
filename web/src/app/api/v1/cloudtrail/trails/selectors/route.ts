import { selectorsSchema } from "@/features/cloudtrail/schemas/cloudtrail-schemas";
import { putSelectors } from "@/server/cloudtrail/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  await putSelectors(selectorsSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
