import { alarmStateSchema } from "@/features/cloudwatch/schemas/cloudwatch-schemas";
import { setAlarmState } from "@/server/cloudwatch/alarms";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await setAlarmState(alarmStateSchema.parse(await readJson(request)))));
