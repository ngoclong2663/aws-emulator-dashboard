import { route } from "@/server/http/handler";
import { listGroups } from "@/server/logs/groups";

export const GET = route(async () => Response.json(await listGroups()));
