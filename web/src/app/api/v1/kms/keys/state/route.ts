import { keyStateSchema } from "@/features/kms/schemas/kms-schemas";
import { readJson, route } from "@/server/http/handler";
import { setKeyState } from "@/server/kms/keys";

export const POST = route(async (request) => Response.json(await setKeyState(keyStateSchema.parse(await readJson(request)))));
