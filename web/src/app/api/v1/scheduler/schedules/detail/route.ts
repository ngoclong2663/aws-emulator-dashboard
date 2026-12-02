import { scheduleQuerySchema } from "@/features/events/schemas/events-schemas";
import { getSchedule } from "@/server/events/schedules";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const { group, name } = scheduleQuerySchema.parse(queryOf(request));
  return Response.json(await getSchedule(group, name));
});
