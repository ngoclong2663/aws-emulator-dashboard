import { resourcesQuerySchema } from "@/features/config/schemas/config-schemas";
import { listResources } from "@/server/config/resources";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await listResources(resourcesQuerySchema.parse(queryOf(request)).type)));
