import { streamSchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { tableParamSchema } from "@/server/dynamodb/params";
import { setStream } from "@/server/dynamodb/settings";
import { readJson, route } from "@/server/http/handler";

export const PUT = route<{ table: string }>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  await setStream(table, streamSchema.parse(await readJson(request)).viewType);
  return new Response(null, { status: 204 });
});
