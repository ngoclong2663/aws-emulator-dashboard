import { alarmQuerySchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { getAlarm } from "@/server/cloudwatch/alarms";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getAlarm(alarmQuerySchema.parse(queryOf(request)).name)));
