import { distributionQuerySchema } from "@/features/cloudfront/schemas/cloudfront-schemas";
import { getDistribution } from "@/server/cloudfront/distributions";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getDistribution(distributionQuerySchema.parse(queryOf(request)).id)));
