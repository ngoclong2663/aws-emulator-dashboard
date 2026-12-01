import { listParameterGroups } from "@/server/elasticache/others";
import { route } from "@/server/http/handler";

export const GET = route(async () => Response.json({ parameterGroups: await listParameterGroups() }));
