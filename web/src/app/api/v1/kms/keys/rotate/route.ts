import { rotateSchema } from "@/features/kms/schemas/kms-schemas";
import { readJson, route } from "@/server/http/handler";
import { rotateNow } from "@/server/kms/keys";

export const POST = route(async (request) => Response.json(await rotateNow(rotateSchema.parse(await readJson(request)).id)));
