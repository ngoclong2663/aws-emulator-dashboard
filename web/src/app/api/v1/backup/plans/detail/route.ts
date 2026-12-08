import { planQuerySchema } from "@/features/backup/schemas/backup-schemas";
import { getPlan } from "@/server/backup/plans";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getPlan(planQuerySchema.parse(queryOf(request)).id)));
