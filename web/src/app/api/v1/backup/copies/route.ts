import { copySchema } from "@/features/backup/schemas/backup-schemas";
import { startCopy } from "@/server/backup/jobs";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await startCopy(copySchema.parse(await readJson(request)))));
