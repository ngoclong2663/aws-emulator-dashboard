import { decryptSchema } from "@/features/kms/schemas/kms-schemas";
import { readJson, route } from "@/server/http/handler";
import { NO_STORE } from "@/server/http/query";
import { decrypt } from "@/server/kms/keys";

export const POST = route(async (request) => Response.json(await decrypt(decryptSchema.parse(await readJson(request))), NO_STORE));
