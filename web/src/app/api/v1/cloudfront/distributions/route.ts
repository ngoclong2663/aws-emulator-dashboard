import { distributionUpdateSchema } from "@/features/cloudfront/schemas/cloudfront-schemas";
import { listDistributions, updateDistribution } from "@/server/cloudfront/distributions";
import { readJson, route } from "@/server/http/handler";

export const GET = route(async () => Response.json(await listDistributions()));

export const PUT = route(async (request) => Response.json(await updateDistribution(distributionUpdateSchema.parse(await readJson(request)))));
