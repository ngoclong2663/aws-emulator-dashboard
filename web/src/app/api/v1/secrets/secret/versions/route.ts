import { secretQuerySchema } from "@/features/secrets/schemas/secrets-schemas";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";
import { listVersions } from "@/server/secrets/secrets";

export const GET = route(async (request) => Response.json({ versions: await listVersions(secretQuerySchema.parse(queryOf(request)).id) }));
