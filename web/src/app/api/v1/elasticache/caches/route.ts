import { cachesQuerySchema } from "@/features/elasticache/schemas/elasticache-schemas";
import { listCaches } from "@/server/elasticache/caches";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json({ caches: await listCaches(cachesQuerySchema.parse(queryOf(request)).vpc) }));
