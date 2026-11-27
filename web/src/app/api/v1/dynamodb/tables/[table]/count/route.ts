import { tableParamSchema } from "@/server/dynamodb/params";
import { countItems } from "@/server/dynamodb/tables";
import { route } from "@/server/http/handler";

/** Live item count (Scan + Select COUNT): DescribeTable's ItemCount is always 0 in the emulator. */
export const POST = route<{ table: string }>(async (_request, params) => {
  const { table } = tableParamSchema.parse(params);
  return Response.json(await countItems(table));
});
