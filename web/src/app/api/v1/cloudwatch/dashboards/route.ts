import { listDashboards } from "@/server/cloudwatch/alarms";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json(await listDashboards()));
