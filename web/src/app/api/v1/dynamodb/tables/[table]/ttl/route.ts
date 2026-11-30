import { ttlSchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { tableParamSchema } from "@/server/dynamodb/params";
import { getTtl, setTtl } from "@/server/dynamodb/settings";
import { readJson, route } from "@/server/http/handler";

type TParams = { table: string };

export const GET = route<TParams>(async (_request, params) => Response.json(await getTtl(tableParamSchema.parse(params).table)));

export const PUT = route<TParams>(async (request, params) => {
  const { table } = tableParamSchema.parse(params);
  await setTtl(table, ttlSchema.parse(await readJson(request)));
  return new Response(null, { status: 204 });
});
