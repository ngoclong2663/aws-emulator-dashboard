import { keyQuerySchema } from "@/features/kms/schemas/kms-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { keyUsers } from "@/server/kms/used-by";

export const GET = route(async (request) => Response.json(await keyUsers(keyQuerySchema.parse(queryOf(request)).id)));
