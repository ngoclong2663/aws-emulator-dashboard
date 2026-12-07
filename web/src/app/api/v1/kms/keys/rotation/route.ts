import { rotationSchema } from "@/features/kms/schemas/kms-schemas";
import { readJson, route } from "@/server/http/handler";
import { setRotation } from "@/server/kms/keys";

export const POST = route(async (request) => Response.json(await setRotation(rotationSchema.parse(await readJson(request)))));
