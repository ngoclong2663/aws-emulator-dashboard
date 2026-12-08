import { vaultQuerySchema, vaultSchema } from "@/features/backup/schemas/backup-schemas";
import { deleteVault, listVaults, putVault } from "@/server/backup/vaults";
import { readJson, route } from "@/server/http/handler";
import { queryOf } from "@/server/http/query";

export const GET = route(async () => Response.json({ vaults: await listVaults() }));

export const PUT = route(async (request) => Response.json(await putVault(vaultSchema.parse(await readJson(request)).name)));

export const DELETE = route(async (request) => {
  await deleteVault(vaultQuerySchema.parse(queryOf(request)).name);
  return new Response(null, { status: 204 });
});
