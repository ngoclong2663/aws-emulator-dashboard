import { cleanupSchema } from "@/features/athena/schemas/athena-schemas";
import { cleanupResults } from "@/server/athena/workgroups";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await cleanupResults(cleanupSchema.parse(await readJson(request)).workgroup)));
