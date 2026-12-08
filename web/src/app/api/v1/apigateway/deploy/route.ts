import { deploySchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { deploy } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await deploy(deploySchema.parse(await readJson(request)))));
