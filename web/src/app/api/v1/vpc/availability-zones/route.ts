import { route } from "@/server/http/handler";
import { listZones } from "@/server/vpc/topology";

export const GET = route(async () => Response.json({ zones: await listZones() }));
