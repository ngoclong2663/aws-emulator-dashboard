import { listBuses } from "@/server/events/rules";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ buses: await listBuses() }));
