import { groupQuerySchema, refreshSchema } from "@/features/autoscaling/schemas/autoscaling-schemas";
import { cancelRefresh, startRefresh } from "@/server/autoscaling/writes";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const POST = route(async (request) => Response.json(await startRefresh(refreshSchema.parse(await readJson(request)))));

export const DELETE = route(async (request) => Response.json(await cancelRefresh(groupQuerySchema.parse(queryOf(request)).name)));
