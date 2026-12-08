import { triggerPermissionSchema } from "@/features/cognito/schemas/cognito-schemas";
import { allowTrigger } from "@/server/cognito/writes";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await allowTrigger(triggerPermissionSchema.parse(await readJson(request)))));
