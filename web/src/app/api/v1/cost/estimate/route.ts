import { readJson, route } from "@/server/http/handler";
import { estimateCost } from "@/server/tags/estimate";
import { parseEstimateRequest } from "@/server/tags/estimate-request";

export const POST = route(async (request) => Response.json(await estimateCost(parseEstimateRequest(await readJson(request)))));
