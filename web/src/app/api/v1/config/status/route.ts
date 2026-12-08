import { getStatus } from "@/server/config/status";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json(await getStatus()));
