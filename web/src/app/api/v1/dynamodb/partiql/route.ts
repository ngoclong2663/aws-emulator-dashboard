import { statementSchema } from "@/features/dynamodb/schemas/dynamodb-schemas";
import { executeStatement } from "@/server/dynamodb/settings";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => {
  const { statement, limit, nextToken } = statementSchema.parse(await readJson(request));
  return Response.json(await executeStatement(statement, limit, nextToken));
});
