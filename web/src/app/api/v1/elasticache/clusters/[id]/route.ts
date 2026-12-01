import { cacheParamSchema } from "@/features/elasticache/schemas/elasticache-schemas";
import { getCache } from "@/server/elasticache/caches";
import { route } from "@/server/http/handler";

export const GET = route<{ id: string }>(async (_request, params) => Response.json(await getCache("cluster", cacheParamSchema.parse(params).id)));
