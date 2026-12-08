import { lockSchema } from "@/features/backup/schemas/backup-schemas";
import { lockVault } from "@/server/backup/vaults";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await lockVault(lockSchema.parse(await readJson(request)))));
