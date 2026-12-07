import { route } from "@/server/http/handler";
import { listZones } from "@/server/route53/zones";

export const GET = route(async () => Response.json(await listZones()));
