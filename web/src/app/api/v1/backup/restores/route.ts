import { restoreSchema } from "@/features/backup/schemas/backup-schemas";
import { startRestore } from "@/server/backup/jobs";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await startRestore(restoreSchema.parse(await readJson(request)))));
