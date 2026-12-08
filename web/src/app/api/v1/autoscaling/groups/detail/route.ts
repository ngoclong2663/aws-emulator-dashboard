import { groupQuerySchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { getGroup } from "@/server/autoscaling/groups";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getGroup(groupQuerySchema.parse(queryOf(request)).name)));
