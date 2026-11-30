import { protectionSchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { tableParamSchema } from "@/server/dynamodb/params";
import { setProtection } from "@/server/dynamodb/settings";
import { readJson, route } from "@/server/http/handler";

export const PUT = route<{ table: string }>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  await setProtection(table, protectionSchema.parse(await readJson(request)).enabled);
  return new Response(null, { status: 204 });
});
