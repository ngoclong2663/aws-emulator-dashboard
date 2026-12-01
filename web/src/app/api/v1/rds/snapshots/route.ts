import { route } from "@/server/http/handler";
import { listSnapshots } from "@/server/rds/others";

export const GET = route(async () => Response.json({ snapshots: await listSnapshots() }));
