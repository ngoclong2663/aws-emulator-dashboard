import { partitionsSchema } from "@/features/athena/schemas/athena-schemas";
import { loadPartitions } from "@/server/athena/workgroups";
import { readJson, route } from "@/server/http/handler";

export const POST = route(async (request) => Response.json(await loadPartitions(partitionsSchema.parse(await readJson(request)))));
