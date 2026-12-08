import { vaultQuerySchema } from "@/features/backup/schemas/backup-schemas";
import { getVault } from "@/server/backup/vaults";
import { route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async (request) => Response.json(await getVault(vaultQuerySchema.parse(queryOf(request)).name)));
