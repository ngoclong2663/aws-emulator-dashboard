import { route } from "@/server/http/handler";
import { listParameterGroups } from "@/server/rds/others";

export const GET = route(async () => Response.json({ parameterGroups: await listParameterGroups() }));
