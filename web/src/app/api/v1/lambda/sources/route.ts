import { sourceQuerySchema } from "@/features/lambda/schemas/lambda-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listSourceTriggers } from "@/server/lambda/functions";

export const GET = route(async (request) => {
  const { arn } = sourceQuerySchema.parse(queryOf(request));
  return Response.json({ triggers: await listSourceTriggers(arn) });
});
