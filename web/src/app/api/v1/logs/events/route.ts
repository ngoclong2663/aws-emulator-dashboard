import { logEventsQuerySchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { streamEvents } from "@/server/logs/groups";

export const GET = route(async (request) => {
  const q = logEventsQuerySchema.parse(queryOf(request));
  return Response.json(await streamEvents(q.group, q.stream));
});
