import { keyQuerySchema } from "@/features/kms/schemas/kms-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { getKey } from "@/server/kms/keys";

export const GET = route(async (request) => Response.json(await getKey(keyQuerySchema.parse(queryOf(request)).id)));
