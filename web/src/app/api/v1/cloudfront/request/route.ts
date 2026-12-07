import { requestSchema } from "@/features/cloudfront/schemas/cloudfront-schemas";
import { requestThrough } from "@/server/cloudfront/request";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE } from "@/server/http/query";

export const POST = route(async (request) => Response.json(await requestThrough(requestSchema.parse(await readJson(request))), NO_STORE));
