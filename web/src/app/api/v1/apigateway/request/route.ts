import { requestSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { sendRequest } from "@/server/apigateway/request";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await sendRequest(requestSchema.parse(await readJson(request)))));
