import { alarmQuerySchema, alarmSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { deleteAlarm, listAlarms, putAlarm } from "@/server/cloudwatch/alarms";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json(await listAlarms()));

export const PUT = route(async (request) => Response.json(await putAlarm(alarmSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => {
  await deleteAlarm(alarmQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
