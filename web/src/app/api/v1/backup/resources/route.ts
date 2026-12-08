import { listResources } from "@/server/backup/resources";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ resources: await listResources() }));
