import { scheduleQuerySchema } from "@/features/events/schemas/events-schemas";
import { getScheduleInput } from "@/server/events/schedules";
import { route } from "@/server/http/handler";
import { NO_STORE, queryOf } from "@/server/http/query";

export const GET = route(async (request) => {
  const { group, name } = scheduleQuerySchema.parse(queryOf(request));
  return Response.json(await getScheduleInput(group, name), NO_STORE);
});
