import { permissionSchema } from "@/features/apigateway/schemas/apigateway-schemas";
import { allowFunction } from "@/server/apigateway/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await allowFunction(permissionSchema.parse(await readJson(request)))));
