import { functionTestSchema } from "@/features/cloudfront/schemas/cloudfront-schemas";
import { testFunction } from "@/server/cloudfront/distributions";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE } from "@/server/http/query";

export const POST = route(async (request) => Response.json(await testFunction(functionTestSchema.parse(await readJson(request))), NO_STORE));
