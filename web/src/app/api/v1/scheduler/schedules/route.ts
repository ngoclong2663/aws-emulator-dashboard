import { schedulesQuerySchema } from "@/features/events/schemas/events-schemas";
import { listSchedules } from "@/server/events/schedules";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json({ schedules: await listSchedules(schedulesQuerySchema.parse(queryOf(request)).group) }));
