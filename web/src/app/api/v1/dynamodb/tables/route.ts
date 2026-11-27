import { createTableBodySchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { createTable, listTables } from "@/server/dynamodb/tables";
import { readJson, route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ tables: await listTables() }));

export const POST = route(async (request) => {
  const body = createTableBodySchema.parse(await readJson(request));
  await createTable(body);
  return Response.json({ name: body.name }, { status: 201 });
});
